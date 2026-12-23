import { describe, expect, it } from 'vitest'
import { TaskStatus } from '@karine/types'
import { routeFilterPreset, tasksFilterChrome } from '@/logic/tasksFilterChrome'

const NONE = { priorities: [], tagIds: [], noTags: false, datePresetKey: '', status: TaskStatus.active }

describe('Route filter preset', () => {
  it('owns the start date on Today and Next 7 days, edit routes included', () => {
    expect(routeFilterPreset('org-tasks-today')).toEqual({ datePresetKey: 'today' })
    expect(routeFilterPreset('org-tasks-next-seven-days-edit-task')).toEqual({ datePresetKey: 'week' })
  })

  it('owns the status on Completed and Archived, and the tag on a tag list', () => {
    expect(routeFilterPreset('org-tasks-completed')).toEqual({ status: TaskStatus.completed })
    expect(routeFilterPreset('org-tasks-archived-edit-task')).toEqual({ status: TaskStatus.archived })
    expect(routeFilterPreset('org-tasks-tag', 'tag_1')).toEqual({ tagIds: ['tag_1'] })
  })

  it('owns nothing on Inbox or a List', () => {
    expect(routeFilterPreset('org-tasks-inbox')).toEqual({})
    expect(routeFilterPreset('tasks')).toEqual({})
  })
})

describe('Navbar filter chrome', () => {
  it('shows every filter and no active filter on a plain list', () => {
    expect(tasksFilterChrome(NONE, {})).toEqual({
      showTagFilter: true,
      showDateFilter: true,
      statusChip: null,
      hasUserFilter: false,
    })
  })

  it('counts a priority from the URL as an active filter', () => {
    expect(tasksFilterChrome({ ...NONE, priorities: ['High'] }, {}).hasUserFilter).toBe(true)
  })

  it('hides the start date filter where the route sets the date, so Today never shows a chip that cannot clear', () => {
    const chrome = tasksFilterChrome({ ...NONE, datePresetKey: 'today' }, { datePresetKey: 'today' })
    expect(chrome.showDateFilter).toBe(false)
    expect(chrome.hasUserFilter).toBe(false)
  })

  it('hides the tag filter on a tag list', () => {
    const chrome = tasksFilterChrome({ ...NONE, tagIds: ['tag_1'] }, { tagIds: ['tag_1'] })
    expect(chrome.showTagFilter).toBe(false)
    expect(chrome.hasUserFilter).toBe(false)
  })

  it('shows a Completed or Archived status from the URL as a chip, but not on the Completed list', () => {
    const fromUrl = tasksFilterChrome({ ...NONE, status: TaskStatus.completed }, {})
    expect(fromUrl.statusChip).toBe(TaskStatus.completed)
    expect(fromUrl.hasUserFilter).toBe(true)
    expect(
      tasksFilterChrome({ ...NONE, status: TaskStatus.completed }, { status: TaskStatus.completed }).statusChip,
    ).toBe(null)
  })
})
