import { describe, expect, it } from 'vitest'
import { assign, filter, flatMap, forEach, get, keyBy, map } from 'lodash'
import { Priority, TaskStatus, type Task } from '@karine/types'
import {
  DETAIL_READING_ORDER,
  buildTasksNavCensus,
  buildTasksNavDocument,
  detailBodyStatus,
  parseNavCatalog,
  resolveFilterId,
  resolveTasksFrame,
  taskRowListLabel,
  type TasksNavTarget,
} from '../tasks-frame'

const CLOCK = { nowMs: 1_749_988_800_000, timezone: 'UTC' }
const TODAY_DUE = 1_749_945_600_000
const TOMORROW_DUE = 1_750_032_000_000
const LATER_DUE = 1_750_636_800_000
const TAG_HOME_COLOR = '#4772FA'
const TAG_WORK_COLOR = '#ef4444'

const frameTask = (overrides: Partial<Task>): Task =>
  assign(
    {},
    {
      id: 'task_base',
      createdAt: CLOCK.nowMs,
      title: 'Task',
      status: TaskStatus.active,
      ownerId: 'owner_1',
      teamId: 'team_inbox',
      priority: Priority.Neutral,
    },
    overrides,
  )

const catalogInput = {
  orgId: 'org_1',
  teams: [
    { _id: 'team_inbox', name: 'Inbox', orgId: 'org_1', isDeletable: false },
    { id: 'team_house', name: 'House', orgId: 'org_1', isDeletable: true },
    { _id: 'team_pending', name: 'Pending', orgId: 'org_1', isDeletable: true },
    { _id: 'team_empty', name: 'Empty', orgId: 'org_1', isDeletable: true },
    { _id: 'team_other_org', name: 'Elsewhere', orgId: 'org_2', isDeletable: true },
    { _id: 'team_nameless', name: '   ', orgId: 'org_1', isDeletable: true },
    { name: 'No id', orgId: 'org_1', isDeletable: true },
  ],
  filters: [
    { _id: 'filter_home', name: 'Home work', teamIds: ['team_inbox', 'team_house', 'team_inbox'] },
    { id: 'filter_blank', name: '  ', teamIds: ['team_house'] },
    { _id: 'filter_empty', name: 'Nobody', teamIds: ['team_empty'] },
  ],
  tags: [
    { _id: 'tag_home', title: 'Home', color: TAG_HOME_COLOR },
    { id: 'tag_work', title: 'Work', color: TAG_WORK_COLOR },
    { _id: 'tag_blank', title: ' ', color: TAG_WORK_COLOR },
  ],
  pendingTeamIds: ['team_pending'],
}

const rowsOf = (target: TasksNavTarget) => {
  const catalog = parseNavCatalog(catalogInput)
  const census = buildTasksNavCensus({
    tasks: [
      frameTask({ id: 'series_a::100', teamId: 'team_inbox', tagIds: ['tag_home'], dueTime: TODAY_DUE }),
      frameTask({ id: 'series_a::200', teamId: 'team_inbox', tagIds: ['tag_home'], dueTime: TODAY_DUE }),
      frameTask({ id: 'task_b', teamId: 'team_house', tagIds: ['tag_home', 'tag_work'], dueTime: TOMORROW_DUE }),
      frameTask({ id: 'task_c', teamId: 'team_house', tagIds: ['tag_work', 'tag_work'], dueTime: LATER_DUE }),
      frameTask({ id: 'task_d', teamId: 'team_inbox' }),
    ],
    nowMs: CLOCK.nowMs,
    timezone: CLOCK.timezone,
  })
  const document = buildTasksNavDocument({ catalog, census, target })
  return {
    catalog,
    census,
    document,
    rows: flatMap(document.sections, (section) => section.rows),
  }
}

describe('resolveTasksFrame', () => {
  const cases = [
    {
      name: 'wide with no task hides the column',
      input: { taskId: undefined, wide: true },
      frame: { column: { kind: 'hidden' }, list: 'full' },
    },
    {
      name: 'blank task id hides the column',
      input: { taskId: '  ', wide: true },
      frame: { column: { kind: 'hidden' }, list: 'full' },
    },
    {
      name: 'wide task opens the detail column',
      input: { taskId: 'task_1', wide: true },
      frame: { column: { kind: 'detail', taskId: 'task_1', placement: 'column' }, list: 'narrow' },
    },
    {
      name: 'narrow task covers the list',
      input: { taskId: 'task_1', wide: false },
      frame: { column: { kind: 'detail', taskId: 'task_1', placement: 'cover' }, list: 'full' },
    },
  ] as const

  forEach(cases, ({ name, input, frame }) => {
    it(name, () => {
      expect(resolveTasksFrame(input)).toEqual(frame)
    })
  })
})

describe('buildTasksNavDocument', () => {
  it('orders Home through Completed and keeps a zero count on the row', () => {
    const { document, rows } = rowsOf({ kind: 'none' })

    expect(map(document.sections, 'id')).toEqual(['start', 'lists', 'filters', 'tags', 'history'])
    expect(map(document.sections, 'heading')).toEqual([null, 'Lists', 'Filters', 'Tags', null])
    expect(map(document.sections, 'manage')).toEqual([null, null, null, 'tags', null])
    expect(map(rows, 'label')).toEqual([
      'Home',
      'Inbox',
      'Today',
      'Next 7 days',
      'Shared Inbox',
      'House',
      'Pending',
      'Empty',
      'Home work',
      'Nobody',
      'Home',
      'Work',
      'Archive',
      'Completed',
    ])
    expect(map(rows, 'target')).toEqual([
      { kind: 'home' },
      { kind: 'inbox' },
      { kind: 'today' },
      { kind: 'next-7-days' },
      { kind: 'shared-inbox' },
      { kind: 'list', teamId: 'team_house' },
      { kind: 'list', teamId: 'team_pending' },
      { kind: 'list', teamId: 'team_empty' },
      { kind: 'filter', filterId: 'filter_home' },
      { kind: 'filter', filterId: 'filter_empty' },
      { kind: 'tag', tagId: 'tag_home' },
      { kind: 'tag', tagId: 'tag_work' },
      { kind: 'archive' },
      { kind: 'completed' },
    ])
    expect(get(keyBy(rows, 'key'), ['list:team_empty', 'badge'])).toEqual({ kind: 'count', count: 0 })
    expect(get(keyBy(rows, 'key'), ['home', 'badge'])).toEqual({ kind: 'none' })
    expect(get(keyBy(rows, 'key'), ['shared-inbox', 'badge'])).toEqual({ kind: 'none' })
    expect(get(keyBy(rows, 'key'), ['archive', 'badge'])).toEqual({ kind: 'none' })
    expect(get(keyBy(rows, 'key'), ['completed', 'badge'])).toEqual({ kind: 'none' })
    expect(get(keyBy(rows, 'key'), ['list:team_house', 'marker'])).toEqual({ kind: 'icon', icon: 'list' })
    expect(get(keyBy(rows, 'key'), ['tag:tag_home', 'marker'])).toEqual({ kind: 'tag', color: TAG_HOME_COLOR })
    expect(get(keyBy(rows, 'key'), ['list:team_pending', 'enabled'])).toBe(false)
  })

  it('selects a single row', () => {
    const { rows } = rowsOf({ kind: 'today' })
    expect(map(filter(rows, 'selected'), 'key')).toEqual(['today'])
  })

  it('stores a closed menu for each row in the catalog', () => {
    const byKey = keyBy(rowsOf({ kind: 'none' }).rows, 'key')

    expect(get(byKey, ['home', 'menu'])).toEqual({ kind: 'none' })
    expect(get(byKey, ['shared-inbox', 'menu'])).toEqual({ kind: 'none' })
    expect(get(byKey, ['archive', 'menu'])).toEqual({ kind: 'none' })
    expect(get(byKey, ['completed', 'menu'])).toEqual({ kind: 'none' })
    expect(get(byKey, ['inbox', 'menu'])).toEqual({
      kind: 'add-task',
      teamId: 'team_inbox',
      triggerLabel: 'Open Inbox actions',
    })
    expect(get(byKey, ['today', 'menu'])).toEqual({
      kind: 'add-task',
      teamId: 'team_inbox',
      triggerLabel: 'Open Today actions',
    })
    expect(get(byKey, ['next-7-days', 'menu'])).toEqual({
      kind: 'add-task',
      teamId: 'team_inbox',
      triggerLabel: 'Open Next 7 days actions',
    })
    expect(get(byKey, ['list:team_house', 'menu'])).toEqual({
      kind: 'list',
      teamId: 'team_house',
      triggerLabel: 'Open list actions',
    })
    expect(get(byKey, ['list:team_pending', 'menu'])).toEqual({ kind: 'none' })
    expect(get(byKey, ['list:team_pending', 'enabled'])).toBe(false)
    expect(get(byKey, ['filter:filter_home', 'menu'])).toEqual({
      kind: 'filter',
      filterId: 'filter_home',
      triggerLabel: 'Open filter actions',
    })
    expect(get(byKey, ['tag:tag_home', 'menu'])).toEqual({
      kind: 'tag',
      tagId: 'tag_home',
      triggerLabel: 'Open tag actions',
    })
  })

  it('closes Today and Next 7 days when Inbox is pending', () => {
    const catalog = parseNavCatalog({
      ...catalogInput,
      pendingTeamIds: ['team_pending', 'team_inbox'],
    })
    const census = buildTasksNavCensus({
      tasks: [],
      nowMs: CLOCK.nowMs,
      timezone: CLOCK.timezone,
    })
    const rows = flatMap(
      get(buildTasksNavDocument({ catalog, census, target: { kind: 'none' } }), 'sections'),
      (section) => get(section, 'rows'),
    )
    const byKey = keyBy(rows, 'key')

    expect(get(byKey, ['inbox', 'menu'])).toEqual({ kind: 'none' })
    expect(get(byKey, ['inbox', 'enabled'])).toBe(false)
    expect(get(byKey, ['today', 'menu'])).toEqual({ kind: 'none' })
    expect(get(byKey, ['next-7-days', 'menu'])).toEqual({ kind: 'none' })
  })

  it('selects Inbox when the target team is the inbox and does not also select a named list', () => {
    const { rows, document } = rowsOf({ kind: 'list', teamId: 'team_inbox' })
    const lists = get(keyBy(document.sections, 'id'), ['lists', 'rows'])

    expect(map(filter(rows, 'selected'), 'key')).toEqual(['inbox'])
    expect(map(lists, (row) => get(row, 'target'))).toEqual([
      { kind: 'list', teamId: 'team_house' },
      { kind: 'list', teamId: 'team_pending' },
      { kind: 'list', teamId: 'team_empty' },
    ])
  })
})

describe('buildTasksNavCensus', () => {
  it('counts today and next 7 days as occurrences and list, tag, and filter badges as unique bases', () => {
    const { census, rows } = rowsOf({ kind: 'filter', filterId: 'filter_home' })
    const byKey = keyBy(rows, 'key')

    expect(get(census, 'todayOccurrenceCount')).toBe(2)
    expect(get(census, 'next7OccurrenceCount')).toBe(1)
    expect(get(census, 'activeBaseCountByTeamId')).toEqual({ team_inbox: 2, team_house: 2 })
    expect(get(census, 'activeBaseCountByTagId')).toEqual({ tag_home: 2, tag_work: 2 })
    expect(get(byKey, ['today', 'badge'])).toEqual({ kind: 'count', count: 2 })
    expect(get(byKey, ['next-7-days', 'badge'])).toEqual({ kind: 'count', count: 1 })
    expect(get(byKey, ['inbox', 'badge'])).toEqual({ kind: 'count', count: 2 })
    expect(get(byKey, ['list:team_house', 'badge'])).toEqual({ kind: 'count', count: 2 })
    expect(get(byKey, ['tag:tag_home', 'badge'])).toEqual({ kind: 'count', count: 2 })
    expect(get(byKey, ['tag:tag_work', 'badge'])).toEqual({ kind: 'count', count: 2 })
    expect(get(byKey, ['filter:filter_home', 'badge'])).toEqual({ kind: 'count', count: 4 })
    expect(map(filter(rows, 'selected'), 'key')).toEqual(['filter:filter_home'])
  })
})

describe('parseNavCatalog', () => {
  it('keeps the non-deletable inbox and drops blank or foreign rows', () => {
    const catalog = parseNavCatalog(catalogInput)

    expect(get(catalog, ['inbox', 'id'])).toBe('team_inbox')
    expect(map(catalog.lists, 'id')).toEqual(['team_house', 'team_pending', 'team_empty'])
    expect(map(catalog.filters, 'id')).toEqual(['filter_home', 'filter_empty'])
    expect(get(catalog, ['filters', 0, 'teamIds'])).toEqual(['team_inbox', 'team_house'])
    expect(map(catalog.tags, 'id')).toEqual(['tag_home', 'tag_work'])
  })
})

describe('resolveFilterId', () => {
  it('returns the query id when it is known, otherwise the first id, otherwise null', () => {
    expect(resolveFilterId('filter_b', ['filter_a', 'filter_b'])).toBe('filter_b')
    expect(resolveFilterId(undefined, ['filter_a', 'filter_b'])).toBe('filter_a')
    expect(resolveFilterId('missing', ['filter_a'])).toBe('filter_a')
    expect(resolveFilterId('filter_a', [])).toBeNull()
  })
})

describe('detailBodyStatus', () => {
  it('lets loading win and keeps a missing task on the route as missing', () => {
    expect(detailBodyStatus(true, { id: 'task_1' })).toBe('loading')
    expect(detailBodyStatus(false, { id: 'task_1' })).toBe('ready')
    expect(detailBodyStatus(false, null)).toBe('missing')
  })
})

describe('taskRowListLabel', () => {
  const names = { team_house: 'House' }

  it('returns the team name on mixed lists and null on inbox and a named list', () => {
    const mixed = ['today', 'next7Days', 'tag', 'dashboard', 'sharedInbox', 'archived', 'completed'] as const

    forEach(mixed, (listKind) => {
      expect(taskRowListLabel({ listKind, teamId: 'team_house', teamNameById: names })).toBe('House')
    })
    expect(taskRowListLabel({ listKind: 'inbox', teamId: 'team_house', teamNameById: names })).toBeNull()
    expect(taskRowListLabel({ listKind: 'team', teamId: 'team_house', teamNameById: names })).toBeNull()
    expect(taskRowListLabel({ listKind: 'today', teamId: 'missing', teamNameById: names })).toBeNull()
  })
})

describe('DETAIL_READING_ORDER', () => {
  it('reads priority, due, repeat, title, description, tags, then list', () => {
    expect(DETAIL_READING_ORDER).toEqual(['priority', 'due', 'repeat', 'title', 'description', 'tags', 'list'])
  })
})
