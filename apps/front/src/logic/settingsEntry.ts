import { findInboxTeam, inboxOrgId, inboxTeamId, type InboxTeamLike } from '@karine/task-logic/inbox'
import { get, isEmpty, trim } from 'lodash'
import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router'

type SettingsTeam = InboxTeamLike & { id?: string }

const settingsTeamId = (team: SettingsTeam | undefined): string | undefined => {
  const id = inboxTeamId(team) || trim(get(team, 'id') ?? '')
  return id === '' ? undefined : id
}

/** Where `/settings` should land: the Account page on the inbox list. */
export const settingsEntryLocation = (
  teams: readonly SettingsTeam[],
  query?: LocationQueryRaw,
): RouteLocationRaw | null => {
  const inbox = findInboxTeam(teams)
  const orgId = inboxOrgId(inbox)
  const teamId = settingsTeamId(inbox)
  if (!orgId || !teamId) return null
  const location: RouteLocationRaw = { name: 'settings-account', params: { orgId, teamId } }
  if (query && !isEmpty(query)) return { ...location, query }
  return location
}
