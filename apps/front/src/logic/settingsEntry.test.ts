import { describe, expect, it } from 'vitest'
import { settingsEntryLocation } from './settingsEntry'

const inbox = { _id: 'team_inbox', orgId: 'org_1', isDeletable: false }
const other = { _id: 'team_other', orgId: 'org_1', isDeletable: true }

describe('settingsEntryLocation', () => {
  it('sends /settings to Account on the inbox list', () => {
    expect(settingsEntryLocation([other, inbox])).toEqual({
      name: 'settings-account',
      params: { orgId: 'org_1', teamId: 'team_inbox' },
    })
  })

  it('reads a nested org id and an id field when _id is missing', () => {
    expect(settingsEntryLocation([{ id: 'team_inbox', isDeletable: false, org: { id: 'org_nested' } }])).toEqual({
      name: 'settings-account',
      params: { orgId: 'org_nested', teamId: 'team_inbox' },
    })
  })

  it('keeps the query from the shorthand URL', () => {
    expect(settingsEntryLocation([inbox], { gcal: 'connected' })).toEqual({
      name: 'settings-account',
      params: { orgId: 'org_1', teamId: 'team_inbox' },
      query: { gcal: 'connected' },
    })
  })

  it('is null when there is no inbox list to hang Settings on', () => {
    expect(settingsEntryLocation([other])).toBeNull()
    expect(settingsEntryLocation([])).toBeNull()
    expect(settingsEntryLocation([{ isDeletable: false, orgId: 'org_1' }])).toBeNull()
  })
})
