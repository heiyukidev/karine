import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  SignInRequiredError,
  callMcpToolWithTransport,
  resetMcpClientSession,
  type McpTransport,
} from "./mcpClient";
import {
  createInboxTaskWithTransport,
  resolveInboxTeamIdFromTeams,
} from "./inboxCapture";

const jsonRpcResult = (id: number, payload: unknown) => ({
  jsonrpc: "2.0",
  id,
  result: {
    content: [{ type: "text", text: JSON.stringify(payload) }],
  },
});

const mcpResponse = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("resolveInboxTeamIdFromTeams", () => {
  it("returns the first Inbox among accessible Lists", () => {
    expect(
      resolveInboxTeamIdFromTeams([
        { _id: "team-notes", isDeletable: true, isActive: true },
        { _id: "team-inbox", isDeletable: false, isActive: true },
        { _id: "team-inbox-2", isDeletable: false, isActive: true },
      ]),
    ).toBe("team-inbox");
  });

  it("throws when no Inbox is present", () => {
    expect(() =>
      resolveInboxTeamIdFromTeams([
        { _id: "team-notes", isDeletable: true, isActive: true },
      ]),
    ).toThrow("No Inbox found among your Lists");
  });
});

describe("Raycast MCP caller", () => {
  beforeEach(() => {
    resetMcpClientSession();
  });

  it("requires Sign in when there is no access token", async () => {
    const transport: McpTransport = {
      mcpUrl: "https://actions.karine.invalid/mcp",
      getAccessToken: async () => null,
      fetchImpl: vi.fn(),
    };

    await expect(
      callMcpToolWithTransport(transport, "list_teams", {}),
    ).rejects.toThrow(SignInRequiredError);
    expect(transport.fetchImpl).not.toHaveBeenCalled();
  });

  it("requires Sign in on 401 and does not mention API key", async () => {
    const fetchImpl = vi.fn(async () =>
      mcpResponse(401, { error: "Unauthorized" }),
    );
    const transport: McpTransport = {
      mcpUrl: "https://actions.karine.invalid/mcp",
      getAccessToken: async () => "clerk-token",
      fetchImpl,
    };

    await expect(
      callMcpToolWithTransport(transport, "list_teams", {}),
    ).rejects.toThrow(SignInRequiredError);
    expect(
      String(
        await callMcpToolWithTransport(transport, "list_teams", {}).catch(
          (e) => e,
        ),
      ),
    ).not.toMatch(/API key/i);
  });

  it("creates a title-only Inbox task on the first Inbox among accessible Lists", async () => {
    const fetchImpl = vi.fn(
      async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          method?: string;
          params?: {
            name?: string;
            arguments?: { title?: string; teamId?: string };
          };
        };
        if (body.method === "initialize")
          return mcpResponse(200, jsonRpcResult(1, {}));
        if (body.method === "notifications/initialized")
          return new Response(null, { status: 202 });
        if (body.params?.name === "list_teams") {
          return mcpResponse(
            200,
            jsonRpcResult(2, [
              { _id: "team-notes", isDeletable: true, isActive: true },
              { _id: "team-inbox", isDeletable: false, isActive: true },
              { _id: "team-inbox-2", isDeletable: false, isActive: true },
            ]),
          );
        }
        if (body.params?.name === "create_task") {
          return mcpResponse(
            200,
            jsonRpcResult(3, {
              _id: "task-1",
              title: body.params.arguments?.title,
              teamId: body.params.arguments?.teamId,
            }),
          );
        }
        return mcpResponse(500, { error: "unexpected" });
      },
    );
    const transport: McpTransport = {
      mcpUrl: "https://actions.karine.invalid/mcp",
      getAccessToken: async () => "clerk-token",
      fetchImpl,
    };

    await createInboxTaskWithTransport(transport, "  Buy milk  ", {
      timeZone: "Europe/Paris",
    });

    const toolCalls = fetchImpl.mock.calls
      .map(([, init]) => JSON.parse(String(init?.body ?? "{}")))
      .filter((body: { method?: string }) => body.method === "tools/call");
    expect(toolCalls[0].params).toEqual({ name: "list_teams", arguments: {} });
    expect(toolCalls[1].params).toEqual({
      name: "create_task",
      arguments: {
        title: "Buy milk",
        teamId: "team-inbox",
        timezone: "Europe/Paris",
      },
    });
  });
});
