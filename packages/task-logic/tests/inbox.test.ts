import { describe, expect, it } from 'vitest'
import { findInboxTeam, findOrgInbox, inboxOrgId, inboxTeamId, isOrgInbox } from '../inbox'

const teams = [
  { _id: 'team_other_org', orgId: 'org_2', isDeletable: false },
  { _id: 'team_deletable', orgId: 'org_1', isDeletable: true },
  { _id: 'team_inbox', orgId: 'org_1', isDeletable: false },
]

describe('findInboxTeam', () => {
  it('returns the first Inbox in the list when no orgId is given', () => {
    expect(findInboxTeam(teams)).toEqual({
      _id: 'team_other_org',
      orgId: 'org_2',
      isDeletable: false,
    })
  })

  it('does not fall back to a deletable team when no orgId is given', () => {
    expect(findInboxTeam([{ _id: 'team_a', orgId: 'org_1', isDeletable: true }])).toBeUndefined()
    expect(findInboxTeam([])).toBeUndefined()
  })

  it('prefers the Inbox in the given org', () => {
    expect(findInboxTeam(teams, { orgId: 'org_1' })).toEqual({
      _id: 'team_inbox',
      orgId: 'org_1',
      isDeletable: false,
    })
  })

  it('falls back to the first team in the org when that org has no Inbox', () => {
    expect(
      findInboxTeam(
        [
          { _id: 'team_other', orgId: 'org_2', isDeletable: false },
          { _id: 'team_a', orgId: 'org_1', isDeletable: true },
          { _id: 'team_b', orgId: 'org_1', isDeletable: true },
        ],
        { orgId: 'org_1' },
      ),
    ).toEqual({ _id: 'team_a', orgId: 'org_1', isDeletable: true })
  })

  it('returns undefined when no team matches the org', () => {
    expect(findInboxTeam(teams, { orgId: 'org_missing' })).toBeUndefined()
  })

  it('matches web nested org.id when filtering by org', () => {
    expect(findInboxTeam([{ isDeletable: false, org: { id: 'org_nested' } }], { orgId: 'org_nested' })).toEqual({
      isDeletable: false,
      org: { id: 'org_nested' },
    })
  })
})

describe('findOrgInbox', () => {
  it('finds only the Org’s own undeletable Inbox List', () => {
    expect(findOrgInbox(teams, 'org_1')?._id).toBe('team_inbox')
    expect(isOrgInbox({ isDeletable: false, org: { id: 'org_nested' } }, 'org_nested')).toBe(true)
  })

  it('never falls back to another List of the Org, or to any Org without an orgId', () => {
    expect(findOrgInbox([{ _id: 'team_shared', orgId: 'org_1', isDeletable: true }], 'org_1')).toBeUndefined()
    expect(findOrgInbox(teams, ' ')).toBeUndefined()
  })
})

describe('inboxTeamId', () => {
  it('reads _id and treats blank as missing', () => {
    expect(inboxTeamId({ _id: 'team_inbox', isDeletable: false })).toBe('team_inbox')
    expect(inboxTeamId({ _id: '  ', isDeletable: false })).toBeUndefined()
    expect(inboxTeamId(undefined)).toBeUndefined()
  })
})

describe('inboxOrgId', () => {
  it('reads orgId or nested org.id', () => {
    expect(inboxOrgId({ orgId: 'org_1', isDeletable: false })).toBe('org_1')
    expect(inboxOrgId({ org: { id: 'org_nested' }, isDeletable: false })).toBe('org_nested')
    expect(inboxOrgId({ orgId: '  ', isDeletable: false })).toBeUndefined()
    expect(inboxOrgId(undefined)).toBeUndefined()
  })
})
