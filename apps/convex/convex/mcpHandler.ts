import { httpAction } from './_generated/server'
import { handleMcpRequest, handleJsonRpc } from './lib/mcpHttp'
import { mcpHttpConfigFromEnv } from './lib/mcpClerkToken'

export { handleJsonRpc, handleMcpRequest }

export const mcpHandler = httpAction(async (ctx, request) => {
  return handleMcpRequest(ctx, request, mcpHttpConfigFromEnv())
})
