import { find, get, trim } from 'lodash'

export type InboxTeamLike = {
  _id?: string
  isDeletable?: boolean
  orgId?: string
  org?: { id?: string }
}

export const inboxTeamId = (team?: InboxTeamLike | null): string | undefined => {
  const id = trim(get(team, '_id') ?? '')
  return id === '' ? undefined : id
}

export const inboxOrgId = (team?: InboxTeamLike | null): string | undefined => {
  const id = trim(get(team, 'orgId') || get(team, 'org.id') || '')
  return id === '' ? undefined : id
}

/**
 * The Org's own Inbox List: the List made with the Org that can't be deleted. Never another List in its place, so
 * a User who joined the Org through a shared List doesn't read that List as their Inbox.
 */
export const isOrgInbox = (team: InboxTeamLike, orgId: string): boolean => {
  const wantedOrgId = trim(orgId)
  return wantedOrgId !== '' && team.isDeletable === false && inboxOrgId(team) === wantedOrgId
}

/** The Org's own Inbox List among `teams`, or nothing: see `isOrgInbox`. */
export const findOrgInbox = <T extends InboxTeamLike>(teams: readonly T[], orgId: string): T | undefined =>
  find(teams, (team) => isOrgInbox(team, orgId))

/** The Inbox List to land in: the Org's own Inbox List, else any List in the Org. */
export const findInboxTeam = <T extends InboxTeamLike>(
  teams: readonly T[],
  opts?: { orgId?: string },
): T | undefined => {
  const wantedOrgId = trim(get(opts, 'orgId') ?? '')
  if (wantedOrgId === '') {
    return find(teams, (team) => team.isDeletable === false)
  }
  return findOrgInbox(teams, wantedOrgId) ?? find(teams, (team) => inboxOrgId(team) === wantedOrgId)
}
