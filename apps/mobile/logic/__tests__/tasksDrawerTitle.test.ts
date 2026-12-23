import { forEach } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import {
  TASKS_DRAWER_INBOX_TITLE,
  TASKS_DRAWER_TASKS_TITLE,
  applyTasksDrawerTitle,
  collectTasksDrawerTitleNavigations,
  resolveTasksScreenTitle,
  type TasksDrawerTitleNavigation,
} from '../tasksDrawerTitle'

const INBOX_ID = 'team_inbox'
const LIST_ID = 'team_house'

const memoryNav = (
  overrides: { parent?: TasksDrawerTitleNavigation; type?: string } = {},
): TasksDrawerTitleNavigation => ({
  setOptions: vi.fn(),
  getParent: () => overrides.parent,
  getState: () => ({ type: overrides.type ?? 'stack' }),
})

describe('resolveTasksScreenTitle', () => {
  it('returns Tasks when teamId is missing', () => {
    expect(resolveTasksScreenTitle({ teamId: '', team: undefined })).toBe(TASKS_DRAWER_TASKS_TITLE)
  })

  it('returns Inbox when the route team is the org Inbox, even before the team row loads', () => {
    expect(
      resolveTasksScreenTitle({
        teamId: INBOX_ID,
        team: undefined,
        inboxTeamId: INBOX_ID,
        teamsLoading: true,
      }),
    ).toBe(TASKS_DRAWER_INBOX_TITLE)
  })

  it('returns Inbox when the loaded team is not deletable', () => {
    expect(
      resolveTasksScreenTitle({
        teamId: INBOX_ID,
        team: { isDeletable: false, name: 'Personal' },
        inboxTeamId: INBOX_ID,
      }),
    ).toBe(TASKS_DRAWER_INBOX_TITLE)
  })

  it('returns the list name for a deletable team', () => {
    expect(
      resolveTasksScreenTitle({
        teamId: LIST_ID,
        team: { isDeletable: true, name: 'House' },
        inboxTeamId: INBOX_ID,
      }),
    ).toBe('House')
  })

  it('does not flash the Expo route template while isDeletable is unknown', () => {
    const loadingTitle = resolveTasksScreenTitle({
      teamId: INBOX_ID,
      team: null,
      teamsLoading: true,
    })

    expect(loadingTitle).toBe(TASKS_DRAWER_INBOX_TITLE)
    expect(loadingTitle).not.toContain('[')
    expect(loadingTitle).not.toBe('teams/[teamId]/tasks')
  })

  it('keeps Inbox while a named list is still loading so the header never shows the path', () => {
    expect(
      resolveTasksScreenTitle({
        teamId: LIST_ID,
        team: undefined,
        inboxTeamId: INBOX_ID,
        teamsLoading: true,
      }),
    ).toBe(TASKS_DRAWER_INBOX_TITLE)
  })

  it('returns Tasks when teams have loaded and the team is missing', () => {
    expect(
      resolveTasksScreenTitle({
        teamId: LIST_ID,
        team: null,
        inboxTeamId: INBOX_ID,
        teamsLoading: false,
      }),
    ).toBe(TASKS_DRAWER_TASKS_TITLE)
  })
})

describe('collectTasksDrawerTitleNavigations', () => {
  it('sets title on the leaf and walks to the drawer, not beyond', () => {
    const tabs = memoryNav({ type: 'tab' })
    const drawer = memoryNav({ parent: tabs, type: 'drawer' })
    const teamScreen = memoryNav({ parent: drawer })
    const leaf = memoryNav({ parent: teamScreen })

    expect(collectTasksDrawerTitleNavigations(leaf)).toEqual([leaf, teamScreen, drawer])
  })

  it('reaches the drawer directly above the leaf', () => {
    const drawer = memoryNav({ type: 'drawer' })
    const leaf = memoryNav({ parent: drawer })

    expect(collectTasksDrawerTitleNavigations(leaf)).toEqual([leaf, drawer])
  })

  it('does not walk to tab chrome when no drawer is above', () => {
    const tabs = memoryNav({ type: 'tab' })
    const leaf = memoryNav({ parent: tabs })

    expect(collectTasksDrawerTitleNavigations(leaf)).toEqual([leaf])
  })
})

describe('applyTasksDrawerTitle', () => {
  it('writes the human title onto every navigator up to the drawer', () => {
    const drawer = memoryNav({ type: 'drawer' })
    const stack = memoryNav({ parent: drawer })
    const leaf = memoryNav({ parent: stack })

    applyTasksDrawerTitle('Next 7 days', leaf)

    forEach([leaf, stack, drawer], (nav) => {
      expect(nav.setOptions).toHaveBeenCalledWith({ title: 'Next 7 days' })
    })
  })
})
