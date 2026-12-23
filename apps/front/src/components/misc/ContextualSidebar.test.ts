import { describe, expect, it, vi } from 'vitest'

vi.mock('@convex/api', () => ({
  api: {},
}))

import { manageTagsLocation, settingsAccountLocation, settingsContactsLocation } from './ContextualSidebar.vue'

describe('settingsContactsLocation', () => {
  it('does not produce route params with teamId: "" when the team id is missing', () => {
    const location = settingsContactsLocation('org_1', '')

    expect(location).toBeNull()
  })

  it('builds the contacts settings route when the team id is present', () => {
    expect(settingsContactsLocation('org_1', 'team_1')).toEqual({
      name: 'settings-contacts',
      params: { orgId: 'org_1', teamId: 'team_1' },
    })
  })
})

describe('settingsAccountLocation', () => {
  it('does not produce route params with teamId: "" when the team id is missing', () => {
    expect(settingsAccountLocation('org_1', '')).toBeNull()
    expect(settingsAccountLocation('org_1', undefined)).toBeNull()
  })

  it('builds the account settings route when the team id is present', () => {
    expect(settingsAccountLocation('org_1', 'team_1')).toEqual({
      name: 'settings-account',
      params: { orgId: 'org_1', teamId: 'team_1' },
    })
  })
})

describe('manageTagsLocation', () => {
  it('has no link without a team id', () => {
    expect(manageTagsLocation('org_1', undefined)).toBeNull()
  })

  it('opens the Tags page, where Archived Tags live too', () => {
    expect(manageTagsLocation('org_1', 'team_1')).toEqual({
      name: 'tags',
      params: { orgId: 'org_1', teamId: 'team_1' },
    })
  })
})
