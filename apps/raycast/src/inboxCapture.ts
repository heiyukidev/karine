import { findInboxTeam, inboxTeamId } from "@karine/task-logic/inbox";
import { trim } from "lodash";
import { callMcpToolWithTransport, type McpTransport } from "./mcpClient";

export type ListTeam = {
  _id: string;
  isDeletable: boolean;
  isActive?: boolean;
};

export const resolveInboxTeamIdFromTeams = (teams: ListTeam[]): string => {
  const id = inboxTeamId(findInboxTeam(teams));
  if (!id) {
    throw new Error("No Inbox found among your Lists");
  }
  return id;
};

export const createInboxTaskWithTransport = async (
  transport: McpTransport,
  title: string,
  options?: { timeZone?: string },
): Promise<void> => {
  const trimmed = trim(title);
  if (!trimmed) {
    throw new Error("Title is required");
  }
  const timezone = trim(
    options?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const teams = await callMcpToolWithTransport<ListTeam[]>(
    transport,
    "list_teams",
    {},
  );
  const teamId = resolveInboxTeamIdFromTeams(teams);
  await callMcpToolWithTransport(transport, "create_task", {
    title: trimmed,
    teamId,
    ...(timezone !== "" ? { timezone } : {}),
  });
};
