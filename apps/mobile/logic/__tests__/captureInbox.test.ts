/**
 * Where a capture lands when it names no List: the live Inbox, else what the Device copy
 * remembers of this org. The Device copy runs on its test ports.
 */
import { openTestDeviceCopy, type TestDeviceCopy } from '@karine/device-copy/testing'
import { afterEach, describe, expect, it } from 'vitest'

import { resolveCaptureInboxTeamId } from '../capture/captureInbox'

let t: TestDeviceCopy
afterEach(() => t.close())

const inboxList = (id: string, orgId: string) => ({ _id: id, orgId, name: 'Inbox', isDeletable: false })

/** A Device copy of org_1 whose Lists hold `lists`, with the Last org set when given. */
const openCopy = (lists: Array<ReturnType<typeof inboxList>>, lastOrg?: { orgId: string; inboxTeamId: string }) => {
  t = openTestDeviceCopy()
  const scoped = t.copy.scope({ userId: 'user_a', orgId: 'org_1' })
  scoped.hydrate({
    lane: { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', teamIds: [] } },
    loadedAt: t.clock.now(),
    tasks: [],
    lists,
  })
  t.clock.advance(1)
  if (lastOrg) t.copy.session.rememberOrg({ userId: 'user_a', ...lastOrg })
  return {
    lastOrg: t.copy.session.lastOrg('user_a'),
    copyLists: scoped.watch({ type: 'lists' }).get(),
  }
}

describe('the Inbox a capture lands on', () => {
  it("is the org's live Inbox when the Lists have loaded", () => {
    const copy = openCopy([inboxList('team_copy', 'org_1')], { orgId: 'org_1', inboxTeamId: 'team_last' })

    expect(resolveCaptureInboxTeamId({ orgId: 'org_1', teams: [inboxList('team_live', 'org_1')], ...copy })).toBe(
      'team_live',
    )
  })

  it("is the Last org's Inbox before the Lists load, when the Last org is this org", () => {
    const copy = openCopy([inboxList('team_copy', 'org_1')], { orgId: 'org_1', inboxTeamId: 'team_last' })

    expect(resolveCaptureInboxTeamId({ orgId: 'org_1', teams: [], ...copy })).toBe('team_last')
  })

  it("is the Device copy's Inbox List when the Last org is another org", () => {
    const copy = openCopy([inboxList('team_copy', 'org_1')], { orgId: 'org_2', inboxTeamId: 'team_other' })
    expect(copy.lastOrg?.orgId).toBe('org_2')

    expect(resolveCaptureInboxTeamId({ orgId: 'org_1', teams: [], ...copy })).toBe('team_copy')
  })

  it('is unset when nothing names an Inbox, or with no org', () => {
    const copy = openCopy([])

    expect(resolveCaptureInboxTeamId({ orgId: 'org_1', teams: [], ...copy })).toBeUndefined()
    expect(
      resolveCaptureInboxTeamId({ orgId: undefined, teams: [inboxList('team_live', 'org_1')], ...copy }),
    ).toBeUndefined()
  })
})
