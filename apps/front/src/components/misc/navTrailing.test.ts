import { describe, expect, it } from 'vitest'
import { get, keyBy } from 'lodash'
import type { TasksNavRow } from '@karine/task-logic/tasks-frame'
import { presentTasksNavRow } from './navTrailing'

const inboxRow = (count: number): TasksNavRow => ({
  key: 'inbox',
  label: 'Inbox',
  target: { kind: 'inbox' },
  marker: { kind: 'icon', icon: 'inbox' },
  badge: { kind: 'count', count },
  menu: { kind: 'add-task', teamId: 'team_inbox', triggerLabel: 'Open Inbox actions' },
  selected: false,
  enabled: true,
})

const houseRow = (): TasksNavRow => ({
  key: 'list:team_house',
  label: 'House',
  target: { kind: 'list', teamId: 'team_house' },
  marker: { kind: 'icon', icon: 'list' },
  badge: { kind: 'count', count: 2 },
  menu: { kind: 'list', teamId: 'team_house', triggerLabel: 'Open list actions' },
  selected: false,
  enabled: true,
})

const disabledListRow = (): TasksNavRow => ({
  key: 'list:team_pending',
  label: 'Pending',
  target: { kind: 'list', teamId: 'team_pending' },
  marker: { kind: 'icon', icon: 'list' },
  badge: { kind: 'count', count: 3 },
  menu: { kind: 'none' },
  selected: false,
  enabled: false,
})

const teams = keyBy(
  [
    { id: 'team_inbox', name: 'Inbox' },
    { id: 'team_house', name: 'House' },
    { id: 'team_pending', name: 'Pending' },
  ],
  'id',
)

const lookup = {
  team: (teamId: string) => get(teams, teamId),
  filter: (filterId: string) => get(keyBy([], 'id'), filterId),
  tag: (tagId: string) => get(keyBy([], 'id'), tagId),
}

const missLookup = {
  team: (teamId: string) => get({}, teamId),
  filter: (filterId: string) => get({}, filterId),
  tag: (tagId: string) => get({}, tagId),
}

describe('presentTasksNavRow', () => {
  it('returns a swap trailing and one Add task item when the team lookup hits', () => {
    const presented = presentTasksNavRow(inboxRow(4), lookup)

    expect(get(presented, ['trailing', 'kind'])).toBe('swap')
    expect(get(presented, ['menu', 'items', 'length'])).toBe(1)
    expect(get(presented, ['menu', 'items', 0, 'label'])).toBe('Add task')
    expect(get(presented, ['menu', 'triggerLabel'])).toBe('Open Inbox actions')
    expect(get(presented, ['menu', 'items', 0, 'team'])).toBe(get(teams, 'team_inbox'))
  })

  it('drops the menu when the team lookup misses', () => {
    const presented = presentTasksNavRow(inboxRow(4), missLookup)

    expect(get(presented, 'menu')).toBeNull()
    expect(get(presented, ['trailing', 'kind'])).toBe('count')
  })

  it('returns Add task, Edit list, and Delete list on one team', () => {
    const presented = presentTasksNavRow(houseRow(), lookup)

    expect(get(presented, ['menu', 'items', 0, 'label'])).toBe('Add task')
    expect(get(presented, ['menu', 'items', 1, 'label'])).toBe('Edit list')
    expect(get(presented, ['menu', 'items', 2, 'label'])).toBe('Delete list')
    expect(get(presented, ['menu', 'items', 0, 'team', 'id'])).toBe('team_house')
    expect(get(presented, ['menu', 'items', 1, 'team', 'id'])).toBe('team_house')
    expect(get(presented, ['menu', 'items', 2, 'team', 'id'])).toBe('team_house')
  })

  it('returns no menu for a disabled row', () => {
    const presented = presentTasksNavRow(disabledListRow(), lookup)

    expect(get(presented, 'menu')).toBeNull()
    expect(get(presented, ['trailing', 'kind'])).toBe('count')
  })

  it('keeps a positive count on swap and still swaps when the count is zero', () => {
    const counted = presentTasksNavRow(inboxRow(4), lookup)
    const empty = presentTasksNavRow(inboxRow(0), lookup)

    expect(get(counted, ['trailing', 'kind'])).toBe('swap')
    expect(get(counted, ['trailing', 'count'])).toBe(4)
    expect(get(empty, ['trailing', 'kind'])).toBe('swap')
    expect(get(empty, ['trailing', 'count'])).toBe(0)
    expect(get(empty, 'menu')).not.toBeNull()
  })
})
