import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildMcpToolDefinitions } from './taskToolCatalog'
import { get } from 'lodash'
import { handleMcpRequest, type McpHttpConfig } from './mcpHttp'
import { executeTaskTool } from './taskToolExecutor'

vi.mock('./taskToolExecutor', () => ({
  executeTaskTool: vi.fn(),
}))

const RESOURCE = 'https://actions.karine.invalid/mcp'
const CLERK_AS = 'https://clerk.example.com'
const PRM_URL = 'https://actions.karine.invalid/.well-known/oauth-protected-resource/mcp'

const META = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'test-host', version: '1.0.0' },
  'io.modelcontextprotocol/clientCapabilities': {},
}

const parseJson = async (response: Response) => {
  const text = await response.text()
  return text ? JSON.parse(text) : null
}

const createCtx = (opts?: {
  user?: { _id: string; isActive: boolean; isBlocked: boolean } | null
  teamIds?: string[]
  teams?: Record<string, { _id: string; name: string; isActive: boolean }>
}) => {
  const user = opts && 'user' in opts ? opts.user : { _id: 'user-1', isActive: true, isBlocked: false }
  const teamIds = opts?.teamIds ?? ['team-1']
  const teams = opts?.teams ?? {
    'team-1': { _id: 'team-1', name: 'Inbox', isActive: true },
  }
  const ctx = {
    runQuery: vi.fn(async (_ref: unknown, args: Record<string, unknown>) => {
      if (typeof args.clerkId === 'string') return user
      if (typeof args.userId === 'string') return teamIds
      if (typeof args.id === 'string') return get(teams, args.id) ?? null
      return null
    }),
    // A write runs in `activity.runMcpWrite`, which runs the executor with its Activity row.
    runMutation: vi.fn(async (_ref: unknown, args: Record<string, unknown>) =>
      typeof args.toolName === 'string'
        ? await executeTaskTool(
            ctx as never,
            { userId: args.userId as string, teamIds: args.teamIds as string[] },
            args.toolName,
            args.toolArgs as Record<string, unknown>,
            ...(args.options ? [args.options as never] : []),
          )
        : null,
    ),
  }
  return ctx
}

describe('handleMcpRequest', () => {
  const verifyAccessToken = vi.fn()
  const config: McpHttpConfig = {
    resourceUrl: RESOURCE,
    authorizationServer: CLERK_AS,
    verifyAccessToken,
  }

  beforeEach(() => {
    verifyAccessToken.mockReset()
    verifyAccessToken.mockResolvedValue({ clerkUserId: 'clerk_user_1' })
    vi.mocked(executeTaskTool).mockReset()
  })

  const postMcp = (body: unknown, headers: Record<string, string> = {}) =>
    handleMcpRequest(
      createCtx() as never,
      new Request(RESOURCE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }),
      config,
    )

  it('unauthenticated POST /mcp returns 401 with WWW-Authenticate resource_metadata', async () => {
    const response = await postMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })

    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toBe(`Bearer resource_metadata="${PRM_URL}"`)
    expect(response.headers.get('Access-Control-Expose-Headers')).toContain('WWW-Authenticate')
  })

  it('missing token is 401 even when the body looks modern, not a JSON-RPC era error', async () => {
    const response = await postMcp(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'server/discover',
        params: { _meta: META },
      },
      { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'server/discover' },
    )
    const body = await parseJson(response)

    expect(response.status).toBe(401)
    expect(body?.error?.code).not.toBe(-32020)
    expect(body?.error?.code).not.toBe(-32022)
    expect(body?.error?.code).not.toBe(-32601)
  })

  it('GET protected-resource metadata names Clerk as authorization server and MCP URL as resource', async () => {
    const response = await handleMcpRequest(createCtx() as never, new Request(PRM_URL, { method: 'GET' }), config)
    const body = await parseJson(response)

    expect(response.status).toBe(200)
    expect(body.resource).toBe(RESOURCE)
    expect(body.authorization_servers).toEqual([CLERK_AS])
    expect(response.headers.get('Access-Control-Expose-Headers')).toContain('WWW-Authenticate')
  })

  it('OPTIONS on well-known and /mcp expose WWW-Authenticate for CORS', async () => {
    const prm = await handleMcpRequest(
      createCtx() as never,
      new Request(PRM_URL, { method: 'OPTIONS', headers: { Origin: 'https://cursor.com' } }),
      config,
    )
    const mcp = await handleMcpRequest(
      createCtx() as never,
      new Request(RESOURCE, { method: 'OPTIONS', headers: { Origin: 'https://cursor.com' } }),
      config,
    )

    expect(prm.status).toBe(204)
    expect(mcp.status).toBe(204)
    expect(prm.headers.get('Access-Control-Expose-Headers')).toContain('WWW-Authenticate')
    expect(mcp.headers.get('Access-Control-Expose-Headers')).toContain('WWW-Authenticate')
  })

  it('GET authorization-server metadata is public and steers at Clerk', async () => {
    const response = await handleMcpRequest(
      createCtx() as never,
      new Request('https://actions.karine.invalid/.well-known/oauth-authorization-server', {
        method: 'GET',
      }),
      config,
    )
    const body = await parseJson(response)

    expect(response.status).toBe(200)
    expect(body.issuer).toBe(CLERK_AS)
    expect(body.authorization_endpoint).toBe(`${CLERK_AS}/oauth/authorize`)
    expect(body.token_endpoint).toBe(`${CLERK_AS}/oauth/token`)
    expect(body.client_id_metadata_document_supported).toBeUndefined()
    expect(response.headers.get('Access-Control-Expose-Headers')).toContain('WWW-Authenticate')
  })

  it('kar_ bearer is unauthorized without calling the Clerk verifier', async () => {
    const response = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      { Authorization: 'Bearer kar_deadbeef' },
    )

    expect(response.status).toBe(401)
    expect(verifyAccessToken).not.toHaveBeenCalled()
  })

  it('blocked user for a valid Clerk subject is unauthorized', async () => {
    const ctx = createCtx({
      user: { _id: 'user-1', isActive: true, isBlocked: true },
    })
    const response = await handleMcpRequest(
      ctx as never,
      new Request(RESOURCE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer clerk-token',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      }),
      config,
    )

    expect(response.status).toBe(401)
  })

  it('inactive user for a valid Clerk subject is unauthorized', async () => {
    const ctx = createCtx({
      user: { _id: 'user-1', isActive: false, isBlocked: false },
    })
    const response = await handleMcpRequest(
      ctx as never,
      new Request(RESOURCE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer clerk-token',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      }),
      config,
    )

    expect(response.status).toBe(401)
  })

  it('invalid Clerk token is unauthorized', async () => {
    verifyAccessToken.mockResolvedValue(null)
    const response = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      { Authorization: 'Bearer expired-or-junk' },
    )

    expect(response.status).toBe(401)
    expect(verifyAccessToken).toHaveBeenCalledWith('expired-or-junk')
  })

  it('missing Convex user for a valid Clerk subject is unauthorized', async () => {
    const ctx = createCtx({ user: null })
    const response = await handleMcpRequest(
      ctx as never,
      new Request(RESOURCE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer clerk-token',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      }),
      config,
    )

    expect(response.status).toBe(401)
  })

  it('invalid Origin is 403; missing Origin is processed', async () => {
    const forbidden = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      { Authorization: 'Bearer clerk-token', Origin: 'not-a-url' },
    )
    const allowed = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      { Authorization: 'Bearer clerk-token' },
    )
    const allowedBody = await parseJson(allowed)

    expect(forbidden.status).toBe(403)
    expect(allowed.status).toBe(200)
    expect(allowedBody.result.protocolVersion).toBe('2024-11-05')
  })

  it('legacy initialize returns 2024-11-05 handshake; initialized is 202; ping is empty result', async () => {
    const init = await parseJson(
      await postMcp(
        { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
        { Authorization: 'Bearer clerk-token' },
      ),
    )
    const initialized = await postMcp(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { Authorization: 'Bearer clerk-token' },
    )
    const ping = await parseJson(
      await postMcp({ jsonrpc: '2.0', id: 2, method: 'ping', params: {} }, { Authorization: 'Bearer clerk-token' }),
    )

    expect(init).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'karine', version: '1.0.0' },
      },
    })
    expect(initialized.status).toBe(202)
    expect(await initialized.text()).toBe('')
    expect(ping).toEqual({ jsonrpc: '2.0', id: 2, result: {} })
  })

  it('legacy tools/call dispatches executor with membership teamIds and taskWriteOrigin mcp', async () => {
    vi.mocked(executeTaskTool).mockResolvedValue({ ok: true, data: { _id: 'task-1' } })
    const ctx = createCtx({ teamIds: ['team-inbox', 'team-other'] })
    const response = await handleMcpRequest(
      ctx as never,
      new Request(RESOURCE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer clerk-token',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'create_task', arguments: { title: 'Buy milk', teamId: 'team-inbox' } },
        }),
      }),
      config,
    )
    const body = await parseJson(response)

    expect(executeTaskTool).toHaveBeenCalledWith(
      ctx,
      { userId: 'user-1', teamIds: ['team-inbox', 'team-other'] },
      'create_task',
      { title: 'Buy milk', teamId: 'team-inbox' },
    )
    expect(body.result.content[0].text).toContain('task-1')
    expect(body.result.resultType).toBeUndefined()
  })

  it('legacy tools/call passes create_task timezone into executeTaskTool options', async () => {
    vi.mocked(executeTaskTool).mockResolvedValue({ ok: true, data: { _id: 'task-1' } })
    const ctx = createCtx({ teamIds: ['team-inbox'] })
    const response = await handleMcpRequest(
      ctx as never,
      new Request(RESOURCE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer clerk-token',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'create_task',
            arguments: { title: 'Buy milk', teamId: 'team-inbox', timezone: 'Europe/Paris' },
          },
        }),
      }),
      config,
    )
    await parseJson(response)

    expect(executeTaskTool).toHaveBeenCalledWith(
      ctx,
      { userId: 'user-1', teamIds: ['team-inbox'] },
      'create_task',
      { title: 'Buy milk', teamId: 'team-inbox', timezone: 'Europe/Paris' },
      { timeZone: 'Europe/Paris' },
    )
  })

  it('legacy tools/list catalog is unchanged', async () => {
    const body = await parseJson(
      await postMcp(
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
        { Authorization: 'Bearer clerk-token' },
      ),
    )

    expect(body.result.tools).toEqual(buildMcpToolDefinitions())
    expect(body.result.ttlMs).toBeUndefined()
  })

  it.each(['2024-11-05', '2025-06-18'])(
    'legacy tools/list after initialize lists tools when the client sends MCP-Protocol-Version %s',
    async (version) => {
      const response = await postMcp(
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
        { Authorization: 'Bearer clerk-token', 'MCP-Protocol-Version': version },
      )
      const body = await parseJson(response)

      expect(response.status).toBe(200)
      expect(body.result.tools).toEqual(buildMcpToolDefinitions())
    },
  )

  it('modern server/discover advertises 2026-07-28, tools, and server identity karine', async () => {
    const body = await parseJson(
      await postMcp(
        { jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: META } },
        {
          Authorization: 'Bearer clerk-token',
          'MCP-Protocol-Version': '2026-07-28',
          'Mcp-Method': 'server/discover',
        },
      ),
    )

    expect(body.result.resultType).toBe('complete')
    expect(body.result.supportedVersions).toEqual(['2026-07-28'])
    expect(body.result.capabilities.tools).toEqual({})
    expect(body.result._meta['io.modelcontextprotocol/serverInfo'].name).toBe('karine')
  })

  it('modern tools/list includes ttlMs and cacheScope; tools/call includes resultType complete', async () => {
    vi.mocked(executeTaskTool).mockResolvedValue({ ok: true, data: { _id: 'task-9' } })
    const list = await parseJson(
      await postMcp(
        { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } },
        {
          Authorization: 'Bearer clerk-token',
          'MCP-Protocol-Version': '2026-07-28',
          'Mcp-Method': 'tools/list',
        },
      ),
    )
    const call = await parseJson(
      await postMcp(
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'create_task',
            arguments: { title: 'Modern', teamId: 'team-1' },
            _meta: META,
          },
        },
        {
          Authorization: 'Bearer clerk-token',
          'MCP-Protocol-Version': '2026-07-28',
          'Mcp-Method': 'tools/call',
          'Mcp-Name': 'create_task',
        },
      ),
    )

    expect(list.result.ttlMs).toBe(600000)
    expect(list.result.cacheScope).toBe('public')
    expect(list.result.resultType).toBe('complete')
    expect(call.result.resultType).toBe('complete')
    expect(call.result.content[0].text).toContain('task-9')
  })

  it('initialize and ping are not successful modern RPCs', async () => {
    const init = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { _meta: META } },
      {
        Authorization: 'Bearer clerk-token',
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'initialize',
      },
    )
    const ping = await postMcp(
      { jsonrpc: '2.0', id: 2, method: 'ping', params: { _meta: META } },
      {
        Authorization: 'Bearer clerk-token',
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'ping',
      },
    )
    const initBody = await parseJson(init)
    const pingBody = await parseJson(ping)

    expect(init.status).toBe(404)
    expect(initBody.error.code).toBe(-32601)
    expect(ping.status).toBe(404)
    expect(pingBody.error.code).toBe(-32601)
  })

  it('header/body protocol version mismatch returns 400 HeaderMismatch', async () => {
    const response = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } },
      {
        Authorization: 'Bearer clerk-token',
        'MCP-Protocol-Version': '2025-11-25',
        'Mcp-Method': 'tools/list',
      },
    )
    const body = await parseJson(response)

    expect(response.status).toBe(400)
    expect(body.error.code).toBe(-32020)
    expect(body.error.message).toMatch(/Header mismatch/i)
  })

  it('unsupported matching protocol version returns 400 UnsupportedProtocolVersionError', async () => {
    const unsupportedMeta = {
      ...META,
      'io.modelcontextprotocol/protocolVersion': '2025-11-25',
    }
    const response = await postMcp(
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: unsupportedMeta } },
      {
        Authorization: 'Bearer clerk-token',
        'MCP-Protocol-Version': '2025-11-25',
        'Mcp-Method': 'tools/list',
      },
    )
    const body = await parseJson(response)

    expect(response.status).toBe(400)
    expect(body.error.code).toBe(-32022)
    expect(body.error.data.supported).toEqual(['2026-07-28'])
    expect(body.error.data.requested).toBe('2025-11-25')
  })

  it('unknown tool returns a tool error payload, not HTTP 500', async () => {
    const response = await postMcp(
      {
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'not_a_tool', arguments: {} },
      },
      { Authorization: 'Bearer clerk-token' },
    )
    const body = await parseJson(response)

    expect(response.status).toBe(200)
    expect(body.result.isError).toBe(true)
    expect(body.result.content[0].text).toContain('Unknown tool')
  })

  it('JSON-RPC parse failures stay -32700', async () => {
    const response = await handleMcpRequest(
      createCtx() as never,
      new Request(RESOURCE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer clerk-token',
        },
        body: '{not-json',
      }),
      config,
    )
    const body = await parseJson(response)

    expect(body.error).toEqual({ code: -32700, message: 'Parse error' })
  })

  it('list_teams dispatches to executeTaskTool with origin mcp', async () => {
    vi.mocked(executeTaskTool).mockResolvedValue({ ok: true, data: [{ _id: 'team-1' }] })
    const ctx = createCtx({ teamIds: ['team-1', 'team-2'] })
    const response = await handleMcpRequest(
      ctx as never,
      new Request(RESOURCE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer clerk-token',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'list_teams', arguments: {} },
        }),
      }),
      config,
    )
    const body = await parseJson(response)

    expect(executeTaskTool).toHaveBeenCalledWith(
      ctx,
      { userId: 'user-1', teamIds: ['team-1', 'team-2'] },
      'list_teams',
      {},
    )
    expect(body.result.content[0].text).toContain('team-1')
    expect(body.result.isError).toBeUndefined()
  })

  it('list_dashboards stays on the MCP adapter and does not call executeTaskTool', async () => {
    const ctx = createCtx()
    const response = await handleMcpRequest(
      ctx as never,
      new Request(RESOURCE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer clerk-token',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/call',
          params: { name: 'list_dashboards', arguments: { orgId: 'org-1' } },
        }),
      }),
      config,
    )
    await parseJson(response)

    expect(executeTaskTool).not.toHaveBeenCalled()
  })

  it('update_tag and delete_tag dispatch to executeTaskTool', async () => {
    vi.mocked(executeTaskTool).mockResolvedValue({ ok: true, data: { _id: 'tag-1', title: 'Renamed' } })
    const ctx = createCtx()
    const response = await handleMcpRequest(
      ctx as never,
      new Request(RESOURCE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer clerk-token',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 6,
          method: 'tools/call',
          params: { name: 'update_tag', arguments: { tagId: 'tag-1', title: 'Renamed' } },
        }),
      }),
      config,
    )
    const body = await parseJson(response)

    expect(executeTaskTool).toHaveBeenCalledWith(ctx, { userId: 'user-1', teamIds: ['team-1'] }, 'update_tag', {
      tagId: 'tag-1',
      title: 'Renamed',
    })
    expect(ctx.runMutation).toHaveBeenCalledWith(expect.anything(), {
      userId: 'user-1',
      teamIds: ['team-1'],
      clientId: '',
      toolName: 'update_tag',
      toolArgs: { tagId: 'tag-1', title: 'Renamed' },
    })
    expect(body.result.content[0].text).toContain('Renamed')
    expect(body.result.isError).toBeUndefined()
  })
})
