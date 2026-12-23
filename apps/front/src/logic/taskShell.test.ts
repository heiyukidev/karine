import { describe, expect, it } from 'vitest'
import { filter, find, get, includes, map } from 'lodash'
import type { TasksFrame } from '@karine/task-logic/tasks-frame'
import { addFieldChrome, listColumnWidth, readIconRail, shellHeading } from './taskShell'

const UTC_NOON_MS = 1749988800000
const UTC_FUTURE_TODAY_MS = UTC_NOON_MS + 60 * 60 * 1000
const CLOCK = { nowMs: UTC_NOON_MS, timezone: 'UTC' }

const frame = (column: TasksFrame['column'], list: TasksFrame['list'] = 'full'): TasksFrame => ({
  column,
  list,
})

const hidden = frame({ kind: 'hidden' })
const cover = frame({ kind: 'detail', taskId: 'task_1', placement: 'cover' })
const docked = frame({ kind: 'detail', taskId: 'task_1', placement: 'column' })

describe('shellHeading', () => {
  it('hides the Home column when wide and still has no noun', () => {
    expect(shellHeading({ routeName: 'org-home', place: 'column', wide: true })).toEqual({ show: false })
    expect(get(shellHeading({ routeName: 'org-home', place: 'column', wide: true }), 'noun')).toBeUndefined()
  })

  it('shows Home on the phone bar when the viewport is narrow', () => {
    expect(shellHeading({ routeName: 'org-home', place: 'phone-bar', wide: false })).toEqual({
      show: true,
      noun: 'Home',
    })
    expect(shellHeading({ routeName: 'org-home', place: 'phone-bar', wide: true })).toEqual({ show: false })
  })

  it('shows the Habits column when wide and hides it when narrow', () => {
    expect(shellHeading({ routeName: 'org-habits', place: 'column', wide: true })).toEqual({
      show: true,
      noun: 'Habits',
    })
    expect(shellHeading({ routeName: 'org-habits', place: 'column', wide: false })).toEqual({ show: false })
  })

  it('shows exactly one Habits place', () => {
    expect(shellHeading({ routeName: 'org-habits', place: 'phone-bar', wide: true })).toEqual({ show: false })
    expect(shellHeading({ routeName: 'org-habits', place: 'phone-bar', wide: false })).toEqual({
      show: true,
      noun: 'Habits',
    })
  })

  it('uses the surface title before a tag name or a team name', () => {
    expect(
      shellHeading({
        routeName: 'org-tasks-today',
        place: 'column',
        wide: true,
        tagName: 'Work',
        teamName: 'House',
      }),
    ).toEqual({ show: true, noun: 'Today' })
    expect(shellHeading({ routeName: 'org-tasks-shared-inbox', place: 'phone-bar', wide: false })).toEqual({
      show: true,
      noun: 'Shared Inbox',
    })
    expect(shellHeading({ routeName: 'org-tasks-today-edit-task', place: 'column', wide: true })).toEqual({
      show: true,
      noun: 'Today',
    })
  })

  it('uses the tag name, then the team name, then Tasks', () => {
    expect(
      shellHeading({
        routeName: 'org-tasks-tag',
        place: 'column',
        wide: true,
        tagName: 'Work',
        teamName: 'House',
      }),
    ).toEqual({ show: true, noun: 'Work' })
    expect(
      shellHeading({ routeName: 'org-tasks-tag', place: 'column', wide: true, tagName: '  ', teamName: 'House' }),
    ).toEqual({ show: true, noun: 'House' })
    expect(shellHeading({ routeName: 'tasks', place: 'column', wide: true, teamName: 'House' })).toEqual({
      show: true,
      noun: 'House',
    })
    expect(shellHeading({ routeName: 'dashboard', place: 'phone-bar', wide: false })).toEqual({
      show: true,
      noun: 'Tasks',
    })
  })

  it('names the Settings page on the phone bar instead of the list', () => {
    expect(shellHeading({ routeName: 'settings-account', place: 'phone-bar', wide: false, teamName: 'Inbox' })).toEqual(
      { show: true, noun: 'Account' },
    )
    expect(shellHeading({ routeName: 'integrations', place: 'phone-bar', wide: false, teamName: 'Inbox' })).toEqual({
      show: true,
      noun: 'Integrations',
    })
    expect(shellHeading({ routeName: 'settings-contacts', place: 'phone-bar', wide: false })).toEqual({
      show: true,
      noun: 'Contacts',
    })
    expect(shellHeading({ routeName: 'settings-teams', place: 'phone-bar', wide: false, teamName: 'Inbox' })).toEqual({
      show: true,
      noun: 'Lists',
    })
    expect(shellHeading({ routeName: 'settings-mcp', place: 'phone-bar', wide: false })).toEqual({
      show: true,
      noun: 'MCP',
    })
    expect(shellHeading({ routeName: 'settings-dashboards', place: 'phone-bar', wide: false })).toEqual({
      show: true,
      noun: 'Filters',
    })
    expect(shellHeading({ routeName: 'settings-dashboard-edit', place: 'phone-bar', wide: false })).toEqual({
      show: true,
      noun: 'Filters',
    })
  })

  it('hides the list column noun on a phone', () => {
    expect(shellHeading({ routeName: 'org-tasks-today', place: 'column', wide: false })).toEqual({ show: false })
    expect(shellHeading({ routeName: 'org-tasks-today', place: 'phone-bar', wide: false })).toEqual({
      show: true,
      noun: 'Today',
    })
  })
})

describe('listColumnWidth', () => {
  it('returns fill for a cover column when wide is true', () => {
    expect(listColumnWidth({ wide: true, frame: cover })).toBe('fill')
    expect(listColumnWidth({ wide: true, frame: frame(cover.column, 'narrow') })).toBe('fill')
  })

  it('returns fill for a phone', () => {
    expect(listColumnWidth({ wide: false, frame: hidden })).toBe('fill')
    expect(listColumnWidth({ wide: false, frame: cover })).toBe('fill')
    expect(listColumnWidth({ wide: false, frame: frame(hidden.column, 'narrow') })).toBe('fill')
  })

  it('returns fill when no task is docked and content when a task is docked', () => {
    expect(listColumnWidth({ wide: true, frame: hidden })).toBe('fill')
    expect(listColumnWidth({ wide: true, frame: frame(hidden.column, 'narrow') })).toBe('fill')
    expect(listColumnWidth({ wide: true, frame: docked })).toBe('content')
  })
})

describe('addFieldChrome', () => {
  it('keeps a quiet border and turns the hint off when the viewport is narrow', () => {
    const chrome = addFieldChrome({
      wide: false,
      descriptionOpen: false,
      dueTimeMs: null,
      clock: CLOCK,
    })

    expect(get(chrome, 'border')).toBe('quiet')
    expect(get(chrome, 'hint')).toBe('off')
    expect(chrome).toEqual({ border: 'quiet', hint: 'off', chipLabel: null })
  })

  it('shows the shift-enter hint only when wide and the description is closed', () => {
    expect(get(addFieldChrome({ wide: true, descriptionOpen: false, dueTimeMs: null, clock: CLOCK }), 'hint')).toBe(
      'shift-enter',
    )
    expect(get(addFieldChrome({ wide: true, descriptionOpen: true, dueTimeMs: null, clock: CLOCK }), 'hint')).toBe(
      'off',
    )
  })

  it('uses the due property row when a due time is set', () => {
    expect(
      addFieldChrome({ wide: true, descriptionOpen: false, dueTimeMs: UTC_FUTURE_TODAY_MS, clock: CLOCK }),
    ).toEqual({ border: 'quiet', hint: 'shift-enter', chipLabel: 'Today 13:00' })
    expect(get(addFieldChrome({ wide: false, descriptionOpen: false, clock: CLOCK }), 'chipLabel')).toBeNull()
  })
})

describe('readIconRail', () => {
  it('returns the Karine mark and the rail SideBar holds', () => {
    const rail = readIconRail()

    expect(get(rail, 'mark')).toEqual({ src: '/img/logo-small.png', alt: 'Karine' })
    expect(map(get(rail, 'entries'), (entry) => get(entry, 'key'))).toEqual(['tasks', 'habits', 'profile'])
    expect(map(get(rail, 'entries'), (entry) => get(entry, 'title'))).toEqual(['Tasks', 'Habits', 'Settings'])
    expect(map(get(rail, 'entries'), (entry) => get(entry, 'icon'))).toEqual(['tasks', 'habits', 'settings'])
    expect(
      get(
        find(get(rail, 'entries'), (entry) => get(entry, 'key') === 'tasks'),
        'activeRouteNames',
      ),
    ).toEqual([
      'org-home',
      'tasks',
      'edit-task',
      'org-tasks-inbox',
      'org-tasks-shared-inbox',
      'org-tasks-today',
      'org-tasks-next-seven-days',
      'org-tasks-archived',
      'org-tasks-completed',
      'org-tasks-tag',
      'org-tasks-inbox-edit-task',
      'org-tasks-shared-inbox-edit-task',
      'org-tasks-today-edit-task',
      'org-tasks-next-seven-days-edit-task',
      'org-tasks-archived-edit-task',
      'org-tasks-completed-edit-task',
      'org-tasks-tag-edit-task',
      'dashboard',
      'dashboard-edit-task',
      'tags',
      'edit-tag',
    ])
    expect(
      get(
        find(get(rail, 'entries'), (entry) => get(entry, 'key') === 'habits'),
        'activeRouteNames',
      ),
    ).toEqual(['org-habits'])
    expect(
      get(
        find(get(rail, 'entries'), (entry) => get(entry, 'key') === 'profile'),
        'activeRouteNames',
      ),
    ).toEqual([
      'settings-account',
      'settings-contacts',
      'integrations',
      'settings-teams',
      'settings-mcp',
      'settings-dashboards',
      'settings-dashboard-create',
      'settings-dashboard-edit',
      'notifications',
    ])
  })

  it('lists org-home once, on the tasks entry', () => {
    const entries = get(readIconRail(), 'entries')
    const hits = filter(entries, (entry) => includes(get(entry, 'activeRouteNames'), 'org-home'))

    expect(map(hits, (entry) => get(entry, 'key'))).toEqual(['tasks'])
  })
})
