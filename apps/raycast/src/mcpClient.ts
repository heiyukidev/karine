import { get, trim } from "lodash";

export const DEFAULT_MCP_URL = "https://actions.karine.invalid/mcp";

export class SignInRequiredError extends Error {
  constructor(message = "Sign in required") {
    super(message);
    this.name = "SignInRequiredError";
  }
}

export type McpTransport = {
  mcpUrl: string;
  getAccessToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
};

type JsonRpcResponse = {
  jsonrpc?: string;
  id?: number;
  result?: {
    content?: Array<{ type?: string; text?: string }>;
    isError?: boolean;
  };
  error?: { code?: number; message?: string };
};

let nextRequestId = 1;
let initializedUrl: string | null = null;

export const resetMcpClientSession = (): void => {
  initializedUrl = null;
  nextRequestId = 1;
};

const jsonRpcCall = async (
  transport: McpTransport,
  token: string,
  method: string,
  params?: Record<string, unknown>,
): Promise<JsonRpcResponse> => {
  const fetchImpl = transport.fetchImpl ?? fetch;
  const res = await fetchImpl(transport.mcpUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: nextRequestId++,
      method,
      params: params ?? {},
    }),
  });

  if (res.status === 401 || res.status === 403) {
    throw new SignInRequiredError();
  }
  if (!res.ok) {
    throw new Error(`MCP request failed (${res.status})`);
  }

  const body = (await res.json()) as JsonRpcResponse;
  if (body.error?.message) {
    throw new Error(body.error.message);
  }
  return body;
};

const parseToolResult = <T>(response: JsonRpcResponse): T => {
  const result = response.result;
  const text = get(result, "content[0].text");
  if (typeof text !== "string") {
    throw new Error("Unexpected MCP response");
  }
  const parsed = JSON.parse(text) as T | { error?: string };
  if (result?.isError) {
    const message =
      typeof parsed === "object" && parsed !== null && "error" in parsed
        ? parsed.error
        : undefined;
    throw new Error(message ?? "Tool call failed");
  }
  return parsed as T;
};

const ensureMcpSession = async (
  transport: McpTransport,
  token: string,
): Promise<void> => {
  if (initializedUrl === transport.mcpUrl) return;
  await jsonRpcCall(transport, token, "initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "karine-raycast", version: "1.0.0" },
  });
  const fetchImpl = transport.fetchImpl ?? fetch;
  await fetchImpl(transport.mcpUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    }),
  });
  initializedUrl = transport.mcpUrl;
};

export const callMcpToolWithTransport = async <T>(
  transport: McpTransport,
  toolName: string,
  args: Record<string, unknown>,
): Promise<T> => {
  const token = await transport.getAccessToken();
  if (!token || trim(token) === "") {
    throw new SignInRequiredError();
  }

  await ensureMcpSession(transport, token);
  const response = await jsonRpcCall(transport, token, "tools/call", {
    name: toolName,
    arguments: args,
  });
  return parseToolResult<T>(response);
};
