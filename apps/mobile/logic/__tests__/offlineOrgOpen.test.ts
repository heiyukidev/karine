import { describe, expect, it } from 'vitest'
import { resolveOfflineOrgOpen } from '../offlineOrgOpen'

const lastOrg = { orgId: 'org_1', inboxTeamId: 'team_inbox' }
const profile = { orgId: 'org_1', inboxTeamId: 'team_inbox' }

describe('resolveOfflineOrgOpen', () => {
  it('opens the remembered Inbox while Clerk loads online', () => {
    expect(
      resolveOfflineOrgOpen({ clerkLoaded: false, userId: null, socketDown: false, profile: null, lastOrg }),
    ).toEqual({ type: 'inbox', orgId: 'org_1', inboxTeamId: 'team_inbox' })
  })

  it('opens the remembered Inbox while Clerk loads offline', () => {
    expect(
      resolveOfflineOrgOpen({ clerkLoaded: false, userId: null, socketDown: true, profile: null, lastOrg }),
    ).toEqual({ type: 'inbox', orgId: 'org_1', inboxTeamId: 'team_inbox' })
  })

  it('opens the profile Inbox once the profile is loaded', () => {
    expect(
      resolveOfflineOrgOpen({ clerkLoaded: true, userId: 'user_1', socketDown: false, profile, lastOrg: null }),
    ).toEqual({ type: 'inbox', orgId: 'org_1', inboxTeamId: 'team_inbox' })
  })

  it('opens the profile Inbox when the socket drops after the profile loaded', () => {
    expect(
      resolveOfflineOrgOpen({ clerkLoaded: true, userId: 'user_1', socketDown: true, profile, lastOrg: null }),
    ).toEqual({ type: 'inbox', orgId: 'org_1', inboxTeamId: 'team_inbox' })
  })

  it('waits for the profile while the socket is up', () => {
    expect(
      resolveOfflineOrgOpen({ clerkLoaded: true, userId: 'user_1', socketDown: false, profile: null, lastOrg }),
    ).toEqual({ type: 'wait' })
  })

  it('stops waiting for the profile when the Convex sign-in failed', () => {
    expect(
      resolveOfflineOrgOpen({
        clerkLoaded: true,
        userId: 'user_1',
        socketDown: false,
        profile: null,
        lastOrg,
        convexSignInFailed: true,
      }),
    ).toEqual({ type: 'convex-sign-in-failed' })
  })

  it('opens the remembered Inbox offline even when the Convex sign-in failed', () => {
    expect(
      resolveOfflineOrgOpen({
        clerkLoaded: true,
        userId: 'user_1',
        socketDown: true,
        profile: null,
        lastOrg,
        convexSignInFailed: true,
      }),
    ).toEqual({ type: 'inbox', orgId: 'org_1', inboxTeamId: 'team_inbox' })
  })

  it('falls back to the remembered Inbox when the socket is down', () => {
    expect(
      resolveOfflineOrgOpen({ clerkLoaded: true, userId: 'user_1', socketDown: true, profile: null, lastOrg }),
    ).toEqual({ type: 'inbox', orgId: 'org_1', inboxTeamId: 'team_inbox' })
  })
})
