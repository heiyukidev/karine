import type { LastOrg, ListRow } from '@karine/device-copy'
import { resolveCaptureComposeTeamId } from '@karine/task-logic/capture'
import { findInboxTeam } from '@karine/task-logic/inbox'

import { resolveInboxTeamIdForOrg } from '@/logic/orgEntry'

/**
 * The Inbox a capture lands on with no List named: the org's live Inbox, else the Last org's
 * Inbox when the Last org is this org, else the Device copy's Inbox List. Undefined with no org.
 */
export const resolveCaptureInboxTeamId = (args: {
  orgId: string | undefined
  teams: Parameters<typeof resolveInboxTeamIdForOrg>[0]
  lastOrg: LastOrg | null
  copyLists: readonly ListRow[]
}): string | undefined => {
  const { orgId, lastOrg } = args
  if (!orgId) return undefined
  const lastOrgInboxTeamId = lastOrg?.orgId === orgId ? (lastOrg.inboxTeamId ?? undefined) : undefined
  return (
    resolveCaptureComposeTeamId(
      resolveInboxTeamIdForOrg(args.teams, orgId),
      lastOrgInboxTeamId,
      findInboxTeam(args.copyLists, { orgId })?._id,
    ) || undefined
  )
}
