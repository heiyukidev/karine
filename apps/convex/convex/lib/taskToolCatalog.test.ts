import { readFileSync } from 'node:fs'
import { difference, every, filter, keys, map } from 'lodash'
import { describe, expect, it } from 'vitest'
import {
  BULK_TASK_WRITE_TOOL_NAMES,
  MCP_EXECUTE_TASK_TOOL_NAMES,
  TASK_TOOL_CATALOG,
  buildMcpToolDefinitions,
} from './taskToolCatalog'

const source = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')
const executorSource = source('./taskToolExecutor.ts')
const mcpHttpSource = source('./mcpHttp.ts')
const handles = (code: string, name: string) => code.includes(`case '${name}'`)

describe('Public MCP tool catalog', () => {
  it('lists each tool once, with a schema whose required args it names', () => {
    const names = map(TASK_TOOL_CATALOG, 'name')
    expect(new Set(names).size).toBe(names.length)
    for (const entry of TASK_TOOL_CATALOG) {
      expect(entry.description.trim(), entry.name).not.toBe('')
      expect(difference(entry.required, keys(entry.properties)), entry.name).toEqual([])
    }
  })

  it('has a case in executeTaskTool for every tool it runs there, and one in mcpHttp for the rest', () => {
    const executed = filter(TASK_TOOL_CATALOG, (entry) => entry.execute === true)
    expect(filter(executed, (entry) => !handles(executorSource, entry.name))).toEqual([])
    const own = filter(TASK_TOOL_CATALOG, (entry) => entry.execute !== true)
    expect(filter(own, (entry) => !handles(mcpHttpSource, entry.name))).toEqual([])
  })

  it('exposes create_team and the bulk Task writes on MCP, run through executeTaskTool', () => {
    const listed = map(buildMcpToolDefinitions(), 'name')
    for (const name of ['create_team', ...BULK_TASK_WRITE_TOOL_NAMES]) {
      expect(listed).toContain(name)
      expect(MCP_EXECUTE_TASK_TOOL_NAMES.has(name)).toBe(true)
    }
    expect(every(buildMcpToolDefinitions(), (tool) => tool.inputSchema.type === 'object')).toBe(true)
  })
})
