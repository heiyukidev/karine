import { describe, expect, it } from 'vitest'
import { mapAppLinkPath } from '@/logic/appLinkPath'

describe('mapAppLinkPath', () => {
  it('rewrites web next-7-days to mobile next-seven-days', () => {
    expect(mapAppLinkPath('/org/org_1/tasks/next-7-days')).toBe('/org/org_1/tasks/next-seven-days')
    expect(mapAppLinkPath('/org/org_1/tasks/next-7-days/task_1')).toBe('/org/org_1/task/task_1')
  })

  it('maps an old Assistant link, with or without a Conversation, to the Org', () => {
    expect(mapAppLinkPath('/org/org_1/assistant')).toBe('/org/org_1')
    expect(mapAppLinkPath('/org/org_1/assistant/conv_1')).toBe('/org/org_1')
  })

  it('maps web home to the Org, which opens on its Tasks home', () => {
    expect(mapAppLinkPath('/org/org_1/home')).toBe('/org/org_1')
  })

  it('canonicalizes nested web task edit paths onto /task/:taskId', () => {
    expect(mapAppLinkPath('/org/org_1/tasks/inbox/task_1')).toBe('/org/org_1/task/task_1')
    expect(mapAppLinkPath('/org/org_1/tasks/today/task_1')).toBe('/org/org_1/task/task_1')
    expect(mapAppLinkPath('/org/org_1/tasks/tags/tag_1/task_1')).toBe('/org/org_1/task/task_1')
    expect(mapAppLinkPath('/org/org_1/teams/team_1/tasks/task_1')).toBe('/org/org_1/task/task_1')
  })

  it('keeps matching list /org paths unchanged', () => {
    expect(mapAppLinkPath('/org/org_1/tasks/today')).toBe('/org/org_1/tasks/today')
    expect(mapAppLinkPath('/org/org_1/teams/team_1/tasks')).toBe('/org/org_1/teams/team_1/tasks')
  })

  it('accepts full https://app.karine.invalid URLs and preserves query', () => {
    expect(mapAppLinkPath('https://app.karine.invalid/org/org_1/tasks/next-7-days?x=1')).toBe(
      '/org/org_1/tasks/next-seven-days?x=1',
    )
    expect(mapAppLinkPath('https://app.karine.invalid/org/org_1/home?x=1')).toBe('/org/org_1?x=1')
  })

  it('rejects non-app hosts and non-/org paths', () => {
    expect(mapAppLinkPath('https://karine.invalid/org/org_1/tasks/today')).toBeNull()
    expect(mapAppLinkPath('/p/token')).toBeNull()
    expect(mapAppLinkPath('/')).toBeNull()
  })
})
