import {
  resolveCaptureCreatePolicy,
  toCaptureCreateInput,
  type CaptureCreateInput,
  type CaptureCreateViewDefaults,
  type TagCatalogSource,
} from '@karine/task-logic/capture'
import { findInboxTeam, inboxOrgId, type InboxTeamLike } from '@karine/task-logic/inbox'
import { trim } from 'lodash'

type TeamLike = InboxTeamLike

/** Where a signed-in User lands: Home in their Inbox's Org. */
export const getPostAuthLandingPath = (teams: TeamLike[]): string | null => {
  const orgId = inboxOrgId(findInboxTeam(teams))
  return orgId ? `/org/${orgId}/home` : null
}

export type TaskViewDefaults = CaptureCreateViewDefaults

export const buildTaskCreateInputFromTitle = ({
  title,
  teamId,
  tagCatalog = [],
  parseOptions,
  viewDefaults,
}: {
  title: string
  teamId?: string
  tagCatalog?: TagCatalogSource[]
  parseOptions: { now: Date | number; timezone: string }
  viewDefaults?: TaskViewDefaults
}): CaptureCreateInput | null =>
  toCaptureCreateInput(
    resolveCaptureCreatePolicy({
      rawTitle: title,
      tagCatalog,
      parseOptions,
      teamId,
      requireTeamId: true,
      viewDefaults,
    }),
    { teamId: trim(teamId ?? ''), rawTitle: title, timezone: parseOptions.timezone },
  )

export const buildInboxTaskCreateInput = ({
  title,
  inboxTeamId,
  tagCatalog = [],
  parseOptions,
}: {
  title: string
  inboxTeamId?: string
  tagCatalog?: TagCatalogSource[]
  parseOptions: { now: Date | number; timezone: string }
}): CaptureCreateInput | null =>
  buildTaskCreateInputFromTitle({
    title,
    teamId: inboxTeamId,
    tagCatalog,
    parseOptions,
  })
