import { find, trim } from 'lodash'

export const TASKS_HAVE_NOT_LOADED = 'Tasks have not loaded'

export type OfflineOrgProfile = {
  orgId: string
  inboxTeamId: string
}

export type OfflineLastOrg = {
  orgId: string
  inboxTeamId: string | null
}

export type OfflineOrgOpen =
  | { type: 'wait' }
  | { type: 'sign-in' }
  | { type: 'inbox'; orgId: string; inboxTeamId: string | null }
  | { type: 'not-loaded' }
  | { type: 'convex-sign-in-failed' }

type ProfileTeam = {
  _id: string
  orgId: string
  isDeletable?: boolean
}

/** Inbox list for an org: the non-deletable List, otherwise the first List in that org. */
export const inboxTeamForOrg = (teams: ProfileTeam[], orgId: string): ProfileTeam | undefined => {
  const inOrg = (team: ProfileTeam) => team.orgId === orgId
  return find(teams, (team) => inOrg(team) && team.isDeletable === false) ?? find(teams, inOrg)
}

export const inboxListHref = (orgId: string, inboxTeamId: string): string =>
  `/org/${trim(orgId)}/teams/${trim(inboxTeamId)}/tasks`

const inboxFrom = (org: OfflineLastOrg): OfflineOrgOpen => ({
  type: 'inbox',
  orgId: org.orgId,
  inboxTeamId: org.inboxTeamId,
})

export const resolveOfflineOrgOpen = (input: {
  clerkLoaded: boolean
  userId: string | null
  socketDown: boolean
  profile: OfflineOrgProfile | null
  lastOrg: OfflineLastOrg | null
  /** Clerk is signed in, but Convex settled on signed out: its token fetch failed. */
  convexSignInFailed?: boolean
}): OfflineOrgOpen => {
  if (!input.clerkLoaded) {
    return input.lastOrg ? inboxFrom(input.lastOrg) : { type: 'wait' }
  }
  if (!input.userId) {
    return input.lastOrg ? inboxFrom(input.lastOrg) : { type: 'sign-in' }
  }
  if (input.profile) {
    return inboxFrom(input.profile)
  }
  if (!input.socketDown) {
    // The profile query only runs once Convex is signed in, so waiting here would never end.
    return input.convexSignInFailed ? { type: 'convex-sign-in-failed' } : { type: 'wait' }
  }
  if (input.lastOrg) {
    return inboxFrom(input.lastOrg)
  }
  return { type: 'not-loaded' }
}
