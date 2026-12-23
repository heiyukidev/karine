import { buildMcpToolDefinitions, MCP_EXECUTE_TASK_TOOL_NAMES } from './taskToolCatalog'
import {
  every,
  filter,
  forEach,
  get,
  includes,
  intersection,
  isArray,
  isUndefined,
  omitBy,
  size,
  startsWith,
  trim,
} from 'lodash'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import type { ActionCtx } from '../_generated/server'
import { isReadTool } from './receiptWrites'
import { executeTaskTool } from './taskToolExecutor'

export type McpAuthContext = {
  userId: Id<'users'>
  teamIds: string[]
  /** The OAuth client the token was issued to, which keys the agent's name in Activity. */
  clientId?: string
}

export type McpAccessTokenClaims = {
  clerkUserId: string
  clientId?: string
}

export type McpHttpConfig = {
  resourceUrl: string
  authorizationServer: string
  verifyAccessToken: (token: string) => Promise<McpAccessTokenClaims | null>
}

type McpRunCtx = Pick<ActionCtx, 'runQuery' | 'runMutation'>

type ProtocolEra = 'legacy' | 'modern'

const MCP_TOOLS = buildMcpToolDefinitions()
const LEGACY_PROTOCOL_VERSION = '2024-11-05'
const MODERN_PROTOCOL_VERSION = '2026-07-28'
const TOOLS_LIST_TTL_MS = 600000
const PROTOCOL_META_KEY = 'io.modelcontextprotocol/protocolVersion'
const SERVER_INFO = { name: 'karine', version: '1.0.0' }

const CORS_ALLOW_HEADERS = 'Authorization, Content-Type, MCP-Protocol-Version, Mcp-Method, Mcp-Name'
const CORS_EXPOSE_HEADERS = 'WWW-Authenticate, MCP-Protocol-Version'

export const protectedResourceMetadataUrl = (resourceUrl: string): string => {
  const url = new URL(resourceUrl)
  return `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`
}

const isValidOrigin = (origin: string): boolean => {
  try {
    const parsed = new URL(origin)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

const corsHeaders = (request: Request): Record<string, string> => {
  const origin = request.headers.get('Origin')
  const allowOrigin = origin && isValidOrigin(origin) ? origin : '*'
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Expose-Headers': CORS_EXPOSE_HEADERS,
    'Access-Control-Max-Age': '86400',
  }
}

const withCors = (request: Request, response: Response): Response => {
  const headers = new Headers(response.headers)
  forEach(corsHeaders(request), (value, key) => {
    if (!headers.has(key)) {
      headers.set(key, value)
    }
  })
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

const jsonResponse = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const jsonRpcError = (id: string | number | null, code: number, message: string, status = 200): Response =>
  jsonResponse({ jsonrpc: '2.0', id, error: { code, message } }, status)

const extractBearer = (header: string | null): string | null => {
  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(trim(header))
  return match ? trim(match[1]) : null
}

const unauthorized = (request: Request, config: McpHttpConfig): Response => {
  const metadataUrl = protectedResourceMetadataUrl(config.resourceUrl)
  return withCors(
    request,
    new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: {
        'Content-Type': 'application/json',
        'WWW-Authenticate': `Bearer resource_metadata="${metadataUrl}"`,
      },
    }),
  )
}

const protocolMetaVersion = (body: unknown): string | undefined => {
  const value = get(body, ['params', '_meta', PROTOCOL_META_KEY])
  return typeof value === 'string' ? value : undefined
}

const isModernRequest = (request: Request, body: unknown): boolean => {
  if (get(body, 'method') === 'server/discover') return true
  if (request.headers.get('Mcp-Method')) return true
  return protocolMetaVersion(body) !== undefined
}

const rpcId = (body: unknown): string | number | null => {
  const id = get(body, 'id')
  if (typeof id === 'string' || typeof id === 'number') return id
  return null
}

const headerMismatch = (id: string | number | null, message: string): Response => jsonRpcError(id, -32020, message, 400)

const validateModernHeaders = (request: Request, body: unknown): Response | null => {
  const id = rpcId(body)
  const method = get(body, 'method')
  const headerVersion = request.headers.get('MCP-Protocol-Version')
  const metaVersion = protocolMetaVersion(body)
  const mcpMethod = request.headers.get('Mcp-Method')
  const mcpName = request.headers.get('Mcp-Name')

  if (!headerVersion || !mcpMethod) {
    return headerMismatch(id, 'Header mismatch: required MCP headers are missing')
  }
  if (headerVersion !== metaVersion) {
    return headerMismatch(
      id,
      `Header mismatch: MCP-Protocol-Version header value '${headerVersion}' does not match body value '${metaVersion}'`,
    )
  }
  if (mcpMethod !== method) {
    return headerMismatch(
      id,
      `Header mismatch: Mcp-Method header value '${mcpMethod}' does not match body value '${method}'`,
    )
  }
  if (method === 'tools/call') {
    const bodyName = get(body, 'params.name')
    if (!mcpName || mcpName !== bodyName) {
      return headerMismatch(
        id,
        `Header mismatch: Mcp-Name header value '${mcpName}' does not match body value '${bodyName}'`,
      )
    }
  }
  if (headerVersion !== MODERN_PROTOCOL_VERSION) {
    return jsonResponse(
      {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32022,
          message: 'Unsupported protocol version',
          data: { supported: [MODERN_PROTOCOL_VERSION], requested: headerVersion },
        },
      },
      400,
    )
  }
  return null
}

const toolResultSuccess = (id: string | number, data: unknown, era: ProtocolEra): Response =>
  jsonResponse({
    jsonrpc: '2.0',
    id,
    result: {
      ...(era === 'modern' ? { resultType: 'complete' } : {}),
      content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    },
  })

const toolResultErr = (id: string | number, message: string, era: ProtocolEra): Response =>
  jsonResponse({
    jsonrpc: '2.0',
    id,
    result: {
      ...(era === 'modern' ? { resultType: 'complete' } : {}),
      content: [{ type: 'text', text: JSON.stringify({ error: message }, null, 2) }],
      isError: true,
    },
  })

async function executeTool(
  ctx: McpRunCtx,
  auth: McpAuthContext,
  name: string,
  rawArgs: Record<string, unknown>,
): Promise<{ ok: true; data: unknown } | { ok: false; message: string }> {
  if (MCP_EXECUTE_TASK_TOOL_NAMES.has(name)) {
    const timeZone = typeof rawArgs.timezone === 'string' ? trim(rawArgs.timezone) : ''
    if (!isReadTool(name)) {
      // A write runs with its Activity row, under the agent's name.
      return await ctx.runMutation(internal.activity.runMcpWrite, {
        userId: auth.userId,
        teamIds: auth.teamIds,
        clientId: auth.clientId ?? '',
        toolName: name,
        toolArgs: rawArgs,
        ...(timeZone !== '' ? { options: { timeZone } } : {}),
      })
    }
    if (timeZone !== '') {
      return executeTaskTool(ctx, { userId: auth.userId, teamIds: auth.teamIds }, name, rawArgs, {
        timeZone,
      })
    }
    return executeTaskTool(ctx, { userId: auth.userId, teamIds: auth.teamIds }, name, rawArgs)
  }
  switch (name) {
    case 'list_dashboards': {
      const orgId = rawArgs.orgId
      if (typeof orgId !== 'string' || !orgId) {
        return { ok: false, message: 'orgId is required' }
      }
      const rows = await ctx.runQuery(internal.dashboards.listByUser, {
        userId: auth.userId,
        orgId,
        isActive: true,
      })
      const filtered = filter(rows, (d) => size(intersection(d.teamIds, auth.teamIds)) > 0)
      return { ok: true, data: filtered }
    }
    case 'get_dashboard': {
      const dashboardId = rawArgs.dashboardId
      if (typeof dashboardId !== 'string' || !dashboardId) {
        return { ok: false, message: 'dashboardId is required' }
      }
      const dashboard = await ctx.runQuery(internal.dashboards.getById, { id: dashboardId })
      if (!dashboard) return { ok: false, message: 'Dashboard not found' }
      if (dashboard.userId !== auth.userId) return { ok: false, message: 'Access denied' }
      return { ok: true, data: dashboard }
    }
    case 'create_dashboard': {
      const name = rawArgs.name
      const orgId = rawArgs.orgId
      const teamIds = rawArgs.teamIds
      if (typeof name !== 'string' || !name) {
        return { ok: false, message: 'name is required' }
      }
      if (typeof orgId !== 'string' || !orgId) {
        return { ok: false, message: 'orgId is required' }
      }
      if (!isArray(teamIds) || size(teamIds) === 0) {
        return { ok: false, message: 'teamIds is required' }
      }
      const teamIdList = filter(teamIds, (x): x is string => typeof x === 'string')
      if (!every(teamIdList, (tid) => includes(auth.teamIds, tid))) {
        return { ok: false, message: 'One or more team ids are not authorized' }
      }
      const insertId = await ctx.runMutation(internal.dashboards.upsert, {
        name,
        userId: auth.userId,
        orgId,
        teamIds: teamIdList,
        isActive: true,
      })
      const dash = await ctx.runQuery(internal.dashboards.getById, { id: insertId })
      return { ok: true, data: dash ?? { id: insertId } }
    }
    case 'update_dashboard': {
      const dashboardId = rawArgs.dashboardId
      if (typeof dashboardId !== 'string' || !dashboardId) {
        return { ok: false, message: 'dashboardId is required' }
      }
      const existing = await ctx.runQuery(internal.dashboards.getById, { id: dashboardId })
      if (!existing) return { ok: false, message: 'Dashboard not found' }
      if (existing.userId !== auth.userId) {
        return { ok: false, message: 'Access denied' }
      }
      const nextTeamIds = rawArgs.teamIds
      if (nextTeamIds !== undefined) {
        if (!isArray(nextTeamIds)) {
          return { ok: false, message: 'teamIds must be an array' }
        }
        const teamIdList = filter(nextTeamIds, (x): x is string => typeof x === 'string')
        if (!every(teamIdList, (tid) => includes(auth.teamIds, tid))) {
          return {
            ok: false,
            message: 'One or more team ids are not authorized',
          }
        }
      }
      const validatedTeamIds =
        nextTeamIds !== undefined ? filter(nextTeamIds, (x): x is string => typeof x === 'string') : undefined
      const patch = omitBy(
        {
          name: rawArgs.name as string | undefined,
          teamIds: validatedTeamIds,
        },
        isUndefined,
      )
      if (size(patch) === 0) {
        return { ok: false, message: 'No fields to update' }
      }
      await ctx.runMutation(internal.dashboards.update, { id: dashboardId, ...patch })
      const dash = await ctx.runQuery(internal.dashboards.getById, { id: dashboardId })
      return { ok: true, data: dash ?? { id: dashboardId } }
    }
    case 'delete_dashboard': {
      const dashboardId = rawArgs.dashboardId
      if (typeof dashboardId !== 'string' || !dashboardId) {
        return { ok: false, message: 'dashboardId is required' }
      }
      const existing = await ctx.runQuery(internal.dashboards.getById, { id: dashboardId })
      if (!existing) return { ok: false, message: 'Dashboard not found' }
      if (existing.userId !== auth.userId) {
        return { ok: false, message: 'Access denied' }
      }
      await ctx.runMutation(internal.dashboards.update, { id: dashboardId, isActive: false })
      return { ok: true, data: { ok: true } }
    }
    default:
      return { ok: false, message: `Unknown tool: ${name}` }
  }
}

/** Keeps the name a client gave, so its writes read by name in Activity. A name that can't be kept never fails the call. */
const rememberAgentName = async (ctx: McpRunCtx, auth: McpAuthContext, name: unknown) => {
  if (typeof name !== 'string' || trim(name) === '') return
  try {
    await ctx.runMutation(internal.activity.rememberMcpAgent, {
      userId: auth.userId,
      clientId: auth.clientId ?? '',
      name,
    })
  } catch (error) {
    console.error('MCP agent name not kept:', error)
  }
}

export async function handleJsonRpc(
  ctx: McpRunCtx,
  auth: McpAuthContext,
  body: unknown,
  era: ProtocolEra = 'legacy',
): Promise<Response> {
  if (body === null || typeof body !== 'object' || isArray(body)) {
    return jsonRpcError(null, -32600, 'Invalid Request')
  }
  const msg = body as Record<string, unknown>
  if (msg.jsonrpc !== '2.0') {
    const rid = get(msg, 'id') as string | number | null | undefined
    return jsonRpcError(rid === undefined ? null : (rid as string | number | null), -32600, 'Invalid Request')
  }

  const method = msg.method
  if (typeof method !== 'string') {
    const rid = get(msg, 'id') as string | number | null | undefined
    return jsonRpcError(rid === undefined ? null : (rid as string | number | null), -32600, 'Invalid Request')
  }

  if (era === 'legacy' && method === 'notifications/initialized') {
    return new Response(null, { status: 202 })
  }

  const id = msg.id
  if (id === undefined) {
    return jsonRpcError(null, -32600, 'Invalid Request')
  }

  const params =
    typeof msg.params === 'object' && msg.params !== null && !isArray(msg.params)
      ? (msg.params as Record<string, unknown>)
      : {}

  if (era === 'modern') {
    // A modern client names itself on each request rather than on `initialize`.
    if (method === 'tools/call') {
      await rememberAgentName(ctx, auth, get(params, ['_meta', 'io.modelcontextprotocol/clientInfo', 'name']))
    }
    switch (method) {
      case 'server/discover':
        return jsonResponse({
          jsonrpc: '2.0',
          id,
          result: {
            resultType: 'complete',
            supportedVersions: [MODERN_PROTOCOL_VERSION],
            capabilities: { tools: {} },
            _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO },
            ttlMs: TOOLS_LIST_TTL_MS,
            cacheScope: 'public',
          },
        })
      case 'tools/list':
        return jsonResponse({
          jsonrpc: '2.0',
          id,
          result: {
            resultType: 'complete',
            tools: MCP_TOOLS,
            ttlMs: TOOLS_LIST_TTL_MS,
            cacheScope: 'public',
          },
        })
      case 'tools/call': {
        const toolName = params.name
        if (typeof toolName !== 'string' || !toolName) {
          return toolResultErr(id as string | number, 'Tool name is required', era)
        }
        const rawArgs =
          typeof params.arguments === 'object' && params.arguments !== null && !isArray(params.arguments)
            ? (params.arguments as Record<string, unknown>)
            : {}
        try {
          const out = await executeTool(ctx, auth, toolName, rawArgs)
          if (!out.ok) {
            return toolResultErr(id as string | number, out.message, era)
          }
          return toolResultSuccess(id as string | number, out.data, era)
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Tool execution failed'
          return toolResultErr(id as string | number, message, era)
        }
      }
      default:
        return jsonRpcError(id as string | number | null, -32601, 'Method not found', 404)
    }
  }

  switch (method) {
    case 'initialize':
      await rememberAgentName(ctx, auth, get(params, ['clientInfo', 'name']))
      return jsonResponse({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: LEGACY_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      })
    case 'ping':
      return jsonResponse({ jsonrpc: '2.0', id, result: {} })
    case 'tools/list':
      return jsonResponse({
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      })
    case 'tools/call': {
      const toolName = params.name
      if (typeof toolName !== 'string' || !toolName) {
        return toolResultErr(id as string | number, 'Tool name is required', era)
      }
      const rawArgs =
        typeof params.arguments === 'object' && params.arguments !== null && !isArray(params.arguments)
          ? (params.arguments as Record<string, unknown>)
          : {}
      try {
        const out = await executeTool(ctx, auth, toolName, rawArgs)
        if (!out.ok) {
          return toolResultErr(id as string | number, out.message, era)
        }
        return toolResultSuccess(id as string | number, out.data, era)
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Tool execution failed'
        return toolResultErr(id as string | number, message, era)
      }
    }
    default:
      return jsonRpcError(id as string | number | null, -32601, 'Method not found')
  }
}

const resolveActor = async (ctx: McpRunCtx, clerkUserId: string): Promise<McpAuthContext | null> => {
  const user = await ctx.runQuery(internal.users.getByClerkId, { clerkId: clerkUserId })
  if (!user || !user.isActive || user.isBlocked) return null
  const teamIds = await ctx.runQuery(internal.users.getTeamIdsForUser, { userId: user._id })
  return { userId: user._id, teamIds }
}

const authenticateRequest = async (
  ctx: McpRunCtx,
  request: Request,
  config: McpHttpConfig,
): Promise<McpAuthContext | null> => {
  const token = extractBearer(request.headers.get('authorization'))
  if (!token || startsWith(token, 'kar_')) return null
  const claims = await config.verifyAccessToken(token)
  if (!claims?.clerkUserId) return null
  const actor = await resolveActor(ctx, claims.clerkUserId)
  return actor && claims.clientId ? { ...actor, clientId: claims.clientId } : actor
}

const wellKnownDocument = (pathname: string, config: McpHttpConfig): unknown | null => {
  if (pathname === '/.well-known/oauth-protected-resource/mcp') {
    return {
      resource: config.resourceUrl,
      authorization_servers: [config.authorizationServer],
      bearer_methods_supported: ['header'],
      scopes_supported: ['openid', 'profile', 'email'],
    }
  }
  if (pathname === '/.well-known/oauth-authorization-server') {
    const authorizationServer = trim(config.authorizationServer).replace(/\/$/, '')
    return {
      issuer: authorizationServer,
      authorization_endpoint: `${authorizationServer}/oauth/authorize`,
      token_endpoint: `${authorizationServer}/oauth/token`,
      jwks_uri: `${authorizationServer}/.well-known/jwks.json`,
      registration_endpoint: `${authorizationServer}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'none'],
      scopes_supported: ['openid', 'profile', 'email'],
    }
  }
  return null
}

export async function handleMcpRequest(ctx: McpRunCtx, request: Request, config: McpHttpConfig): Promise<Response> {
  const origin = request.headers.get('Origin')
  if (origin && !isValidOrigin(origin)) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const pathname = new URL(request.url).pathname

  if (request.method === 'OPTIONS' && (pathname === '/mcp' || wellKnownDocument(pathname, config) !== null)) {
    return withCors(request, new Response(null, { status: 204 }))
  }

  const metadata = wellKnownDocument(pathname, config)
  if (request.method === 'GET' && metadata !== null) {
    return withCors(request, jsonResponse(metadata))
  }

  if (pathname !== '/mcp') {
    return withCors(request, new Response('Not found', { status: 404 }))
  }

  if (request.method !== 'POST') {
    return withCors(request, new Response('Method not allowed', { status: 405 }))
  }

  const auth = await authenticateRequest(ctx, request, config)
  if (!auth) {
    return unauthorized(request, config)
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return withCors(request, jsonRpcError(null, -32700, 'Parse error'))
  }

  const era: ProtocolEra = isModernRequest(request, body) ? 'modern' : 'legacy'
  if (era === 'modern') {
    const mismatch = validateModernHeaders(request, body)
    if (mismatch) return withCors(request, mismatch)
  }

  return withCors(request, await handleJsonRpc(ctx, auth, body, era))
}
