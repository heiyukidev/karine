import { getAccessToken, clearAccessTokens, getMcpUrl } from "./auth";
import {
  SignInRequiredError,
  callMcpToolWithTransport,
  type McpTransport,
} from "./mcpClient";

export { SignInRequiredError, DEFAULT_MCP_URL } from "./mcpClient";

export const getKarineTransport = (): McpTransport => ({
  mcpUrl: getMcpUrl(),
  getAccessToken,
});

export const callMcpTool = async <T>(
  toolName: string,
  args: Record<string, unknown>,
): Promise<T> => {
  try {
    return await callMcpToolWithTransport<T>(
      getKarineTransport(),
      toolName,
      args,
    );
  } catch (error) {
    if (error instanceof SignInRequiredError) {
      await clearAccessTokens();
    }
    throw error;
  }
};
