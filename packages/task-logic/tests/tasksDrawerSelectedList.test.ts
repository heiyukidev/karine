import { describe, expect, it } from 'vitest'
import { filter, get } from 'lodash'
import {
  isTasksDrawerSelectedList,
  planTasksDrawerDelete,
  resolveTasksDrawerDeleteLeave,
  type TasksDrawerListItem,
} from '../tasks-drawer-chrome'

const INBOX = 'team_inbox'
const LIST_A = 'team_list'
const LIST_B = 'team_other'
const FILTER_A = 'dash_1'
const FILTER_B = 'dash_2'
const TAG_A = 'tag_1'
const TAG_B = 'tag_2'

const drawerRows: TasksDrawerListItem[] = [
  { type: 'inbox', teamId: INBOX },
  { type: 'planning', id: 'sharedInbox' },
  { type: 'planning', id: 'today' },
  { type: 'planning', id: 'next7Days' },
  { type: 'planning', id: 'catchUp' },
  { type: 'planning', id: 'habits' },
  { type: 'list', teamId: LIST_A },
  { type: 'list', teamId: LIST_B },
  { type: 'filter', dashboardId: FILTER_A },
  { type: 'filter', dashboardId: FILTER_B },
  { type: 'tag', tagId: TAG_A },
  { type: 'tag', tagId: TAG_B },
  { type: 'archive' },
  { type: 'completed' },
]

const matchingRows = (selected: Parameters<typeof isTasksDrawerSelectedList>[0]) =>
  filter(drawerRows, (item) => isTasksDrawerSelectedList(selected, item))

describe('isTasksDrawerSelectedList Inbox vs lists', () => {
  it('selects Inbox without selecting a List', () => {
    const selected = { type: 'team' as const, teamId: INBOX }
    expect(isTasksDrawerSelectedList(selected, { type: 'inbox', teamId: INBOX })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'list', teamId: LIST_A })).toBe(false)
  })

  it('selects a List without selecting Inbox', () => {
    const selected = { type: 'team' as const, teamId: LIST_A }
    expect(isTasksDrawerSelectedList(selected, { type: 'list', teamId: LIST_A })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'inbox', teamId: INBOX })).toBe(false)
  })
})

describe('isTasksDrawerSelectedList planning and chrome rows', () => {
  it('matches Today', () => {
    const selected = { type: 'today' as const }
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'today' })).toBe(true)
  })

  it('matches Shared Inbox', () => {
    const selected = { type: 'sharedInbox' as const }
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'sharedInbox' })).toBe(true)
  })

  it('matches Next 7 days', () => {
    const selected = { type: 'next7Days' as const }
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'next7Days' })).toBe(true)
  })

  it('matches Catch Up as drawer focus outside list context', () => {
    const selected = { type: 'catchUp' as const }
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'catchUp' })).toBe(true)
  })

  it('matches Habits as drawer focus outside list context', () => {
    const selected = { type: 'habits' as const }
    expect(isTasksDrawerSelectedList(selected, { type: 'planning', id: 'habits' })).toBe(true)
  })

  it('matches Archive', () => {
    const selected = { type: 'archived' as const }
    expect(isTasksDrawerSelectedList(selected, { type: 'archive' })).toBe(true)
  })

  it('matches Completed', () => {
    const selected = { type: 'completed' as const }
    expect(isTasksDrawerSelectedList(selected, { type: 'completed' })).toBe(true)
  })

  it('matches a Tag without selecting another tag', () => {
    const selected = { type: 'tag' as const, tagId: TAG_A }
    expect(isTasksDrawerSelectedList(selected, { type: 'tag', tagId: TAG_A })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'tag', tagId: TAG_B })).toBe(false)
  })

  it('matches a Filter without selecting another filter', () => {
    const selected = { type: 'dashboard' as const, filterId: FILTER_A }
    expect(isTasksDrawerSelectedList(selected, { type: 'filter', dashboardId: FILTER_A })).toBe(true)
    expect(isTasksDrawerSelectedList(selected, { type: 'filter', dashboardId: FILTER_B })).toBe(false)
  })
})

describe('at most one selected row', () => {
  it('selects only Inbox among drawer rows', () => {
    expect(matchingRows({ type: 'team', teamId: INBOX })).toEqual([{ type: 'inbox', teamId: INBOX }])
  })

  it('selects only the matching List', () => {
    expect(matchingRows({ type: 'team', teamId: LIST_A })).toEqual([{ type: 'list', teamId: LIST_A }])
  })

  it('selects only Habits even if a leftover list id is in mind', () => {
    expect(matchingRows({ type: 'habits' })).toEqual([{ type: 'planning', id: 'habits' }])
  })

  it('selects only Catch Up even if a leftover filter id is in mind', () => {
    expect(matchingRows({ type: 'catchUp' })).toEqual([{ type: 'planning', id: 'catchUp' }])
  })
})

describe('resolveTasksDrawerDeleteLeave', () => {
  it('leaves to Inbox when the selected List is deleted', () => {
    expect(
      resolveTasksDrawerDeleteLeave({ type: 'team', teamId: LIST_A }, { type: 'list', teamId: LIST_A }, INBOX),
    ).toEqual({ kind: 'inbox', teamId: INBOX })
  })

  it('leaves to Today when the selected Filter is deleted', () => {
    expect(
      resolveTasksDrawerDeleteLeave(
        { type: 'dashboard', filterId: FILTER_A },
        { type: 'filter', dashboardId: FILTER_A },
        INBOX,
      ),
    ).toEqual({ kind: 'today' })
  })

  it('leaves to Today when the selected Tag is deleted', () => {
    expect(resolveTasksDrawerDeleteLeave({ type: 'tag', tagId: TAG_A }, { type: 'tag', tagId: TAG_A }, INBOX)).toEqual({
      kind: 'today',
    })
  })

  it('returns null when a non-selected List is deleted', () => {
    expect(
      resolveTasksDrawerDeleteLeave({ type: 'team', teamId: LIST_A }, { type: 'list', teamId: LIST_B }, INBOX),
    ).toBeNull()
  })

  it('returns null when a non-selected Filter is deleted', () => {
    expect(
      resolveTasksDrawerDeleteLeave(
        { type: 'dashboard', filterId: FILTER_A },
        { type: 'filter', dashboardId: FILTER_B },
        INBOX,
      ),
    ).toBeNull()
  })

  it('returns null when deleting a List while Catch Up is focused', () => {
    expect(resolveTasksDrawerDeleteLeave({ type: 'catchUp' }, { type: 'list', teamId: LIST_A }, INBOX)).toBeNull()
  })

  it('returns null when deleting a List while Habits is focused', () => {
    expect(resolveTasksDrawerDeleteLeave({ type: 'habits' }, { type: 'list', teamId: LIST_A }, INBOX)).toBeNull()
  })

  it('returns null when deleting a List without an Inbox to leave to', () => {
    expect(
      resolveTasksDrawerDeleteLeave({ type: 'team', teamId: LIST_A }, { type: 'list', teamId: LIST_A }, null),
    ).toBeNull()
  })
})

describe('planTasksDrawerDelete', () => {
  it('yields Delete List confirm chrome without leave when nothing is selected', () => {
    expect(planTasksDrawerDelete({ deleted: { type: 'list', teamId: LIST_A } })).toEqual({
      title: 'Delete List',
      message: 'Are you sure you want to delete this list? This action cannot be undone.',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive' },
      ],
      leave: null,
    })
  })

  it('yields Delete Filter confirm chrome without leave when nothing is selected', () => {
    expect(planTasksDrawerDelete({ deleted: { type: 'filter', dashboardId: FILTER_A } })).toEqual({
      title: 'Delete Filter',
      message: 'Are you sure you want to delete this filter? This action cannot be undone.',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive' },
      ],
      leave: null,
    })
  })

  it('yields Delete Tag confirm chrome without leave when nothing is selected', () => {
    expect(planTasksDrawerDelete({ deleted: { type: 'tag', tagId: TAG_A } })).toEqual({
      title: 'Delete Tag',
      message: 'Are you sure you want to delete this tag? This action cannot be undone.',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive' },
      ],
      leave: null,
    })
  })

  it('includes leave to Inbox when the selected List is deleted', () => {
    expect(
      planTasksDrawerDelete({
        deleted: { type: 'list', teamId: LIST_A },
        selected: { type: 'team', teamId: LIST_A },
        inboxTeamId: INBOX,
      }),
    ).toEqual({
      title: 'Delete List',
      message: 'Are you sure you want to delete this list? This action cannot be undone.',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive' },
      ],
      leave: { kind: 'inbox', teamId: INBOX },
    })
  })

  it('includes leave to Today when the selected Filter is deleted', () => {
    expect(
      get(
        planTasksDrawerDelete({
          deleted: { type: 'filter', dashboardId: FILTER_A },
          selected: { type: 'dashboard', filterId: FILTER_A },
          inboxTeamId: INBOX,
        }),
        'leave',
      ),
    ).toEqual({ kind: 'today' })
  })

  it('includes leave to Today when the selected Tag is deleted', () => {
    expect(
      get(
        planTasksDrawerDelete({
          deleted: { type: 'tag', tagId: TAG_A },
          selected: { type: 'tag', tagId: TAG_A },
          inboxTeamId: INBOX,
        }),
        'leave',
      ),
    ).toEqual({ kind: 'today' })
  })

  it('does not leave when a non-selected List is deleted while another List is focused', () => {
    expect(
      get(
        planTasksDrawerDelete({
          deleted: { type: 'list', teamId: LIST_B },
          selected: { type: 'team', teamId: LIST_A },
          inboxTeamId: INBOX,
        }),
        'leave',
      ),
    ).toBeNull()
  })
})
