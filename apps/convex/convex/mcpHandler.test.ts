import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TASK_TOOL_CATALOG, buildMcpToolDefinitions } from './lib/taskToolCatalog'
import { handleJsonRpc } from './mcpHandler'
import { executeTaskTool } from './lib/taskToolExecutor'
import type { Id } from './_generated/dataModel'

vi.mock('./lib/taskToolExecutor', () => ({
  executeTaskTool: vi.fn(),
}))

const auth = { userId: 'user-1' as Id<'users'>, teamIds: ['team-1'] }
const ctx = { runQuery: vi.fn(), runMutation: vi.fn() } as never

const parseJson = async (response: Response) => {
  const text = await response.text()
  return text ? JSON.parse(text) : null
}

describe('handleJsonRpc', () => {
  beforeEach(() => {
    vi.mocked(executeTaskTool).mockReset()
  })

  it('initialize returns protocolVersion 2024-11-05 and serverInfo name karine', async () => {
    const response = await handleJsonRpc(ctx, auth, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {},
    })
    const body = await parseJson(response)

    expect(body).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'karine', version: '1.0.0' },
      },
    })
  })

  it('tools/list returns the catalog including complete_task and create_task', async () => {
    const response = await handleJsonRpc(ctx, auth, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    })
    const body = await parseJson(response)
    const toolNames = body.result.tools.map((tool: { name: string }) => tool.name)

    expect(toolNames).toEqual(expect.arrayContaining(['complete_task', 'create_task']))
    expect(body.result.tools).toEqual(buildMcpToolDefinitions())
    expect(toolNames).not.toContain('offer_tasks')
    expect(toolNames).toContain('list_teams')
    expect(toolNames).toEqual(expect.arrayContaining(['create_team', 'move_tasks', 'update_tasks']))
  })

  it('tools/list required fields match shared catalog', () => {
    const catalogByName = Object.fromEntries(TASK_TOOL_CATALOG.map((entry) => [entry.name, entry]))
    for (const tool of buildMcpToolDefinitions()) {
      expect(tool.inputSchema.required ?? []).toEqual(catalogByName[tool.name]?.required ?? [])
    }
  })

  it('tools/call runs a write with its Activity row, under the agent', async () => {
    const runMutation = vi.fn().mockResolvedValue({ ok: true, data: { _id: 'task-1' } })
    const writeCtx = { runQuery: vi.fn(), runMutation } as never

    const response = await handleJsonRpc(writeCtx, auth, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'create_task',
        arguments: { title: 'Test task', teamId: 'team-1' },
      },
    })
    const body = await parseJson(response)

    expect(runMutation).toHaveBeenCalledWith(expect.anything(), {
      userId: 'user-1',
      teamIds: ['team-1'],
      clientId: '',
      toolName: 'create_task',
      toolArgs: { title: 'Test task', teamId: 'team-1' },
    })
    expect(executeTaskTool).not.toHaveBeenCalled()
    expect(body.result.content[0].text).toContain('task-1')
  })

  it('returns -32601 for unknown methods', async () => {
    const response = await handleJsonRpc(ctx, auth, {
      jsonrpc: '2.0',
      id: 4,
      method: 'unknown/method',
      params: {},
    })
    const body = await parseJson(response)

    expect(body.error).toEqual({ code: -32601, message: 'Method not found' })
  })

  it('returns 202 for notifications/initialized', async () => {
    const response = await handleJsonRpc(ctx, auth, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    })

    expect(response.status).toBe(202)
    expect(await response.text()).toBe('')
  })

  it('returns -32600 when jsonrpc is missing', async () => {
    const response = await handleJsonRpc(ctx, auth, {
      id: 5,
      method: 'initialize',
      params: {},
    })
    const body = await parseJson(response)

    expect(body.error).toEqual({ code: -32600, message: 'Invalid Request' })
  })
})
