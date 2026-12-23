import { describe, expect, it } from 'vitest'
import { get } from 'lodash'
import { resolveTaskListSurface } from './taskListSurface'

const GENERIC_EMPTY = 'You have nothing here, go out and enjoy nature.'

describe('resolveTaskListSurface', () => {
  describe('today', () => {
    it('returns Today chrome, skipDueDateFilter, and the Today pipeline', () => {
      const surface = resolveTaskListSurface('org-tasks-today')

      expect(get(surface, 'title')).toBe('Today')
      expect(get(surface, 'emptyMessage')).toBe(GENERIC_EMPTY)
      expect(get(surface, 'query')).toEqual({ skipDueDateFilter: true })
      expect(get(surface, 'pipelineKind')).toBe('today')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(true)
    })

    it('treats the Today edit route as the same list surface', () => {
      const surface = resolveTaskListSurface('org-tasks-today-edit-task')

      expect(get(surface, 'title')).toBe('Today')
      expect(get(surface, 'query')).toEqual({ skipDueDateFilter: true })
      expect(get(surface, 'pipelineKind')).toBe('today')
      expect(get(surface, 'view')).toBe('bucketed')
    })
  })

  describe('next7Days', () => {
    it('returns Next 7 days chrome, skipDueDateFilter, and a flat Next-7-days pipeline', () => {
      const surface = resolveTaskListSurface('org-tasks-next-seven-days')

      expect(get(surface, 'title')).toBe('Next 7 days')
      expect(get(surface, 'emptyMessage')).toBe(GENERIC_EMPTY)
      expect(get(surface, 'query')).toEqual({ skipDueDateFilter: true })
      expect(get(surface, 'pipelineKind')).toBe('next7Days')
      expect(get(surface, 'view')).toBe('flat')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(true)
    })

    it('treats the Next 7 days edit route as the same list surface', () => {
      const surface = resolveTaskListSurface('org-tasks-next-seven-days-edit-task')

      expect(get(surface, 'title')).toBe('Next 7 days')
      expect(get(surface, 'query')).toEqual({ skipDueDateFilter: true })
      expect(get(surface, 'pipelineKind')).toBe('next7Days')
      expect(get(surface, 'view')).toBe('flat')
    })
  })

  describe('archived', () => {
    it('returns Archive chrome with all-date buckets and no skipDueDateFilter', () => {
      const surface = resolveTaskListSurface('org-tasks-archived')

      expect(get(surface, 'title')).toBe('Archive')
      expect(get(surface, 'emptyMessage')).toBe(GENERIC_EMPTY)
      expect(get(surface, 'query')).toEqual({})
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(false)
    })

    it('treats the Archive edit route as the same list surface', () => {
      const surface = resolveTaskListSurface('org-tasks-archived-edit-task')

      expect(get(surface, 'title')).toBe('Archive')
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'canAddTask')).toBe(false)
    })
  })

  describe('completed', () => {
    it('returns Completed chrome with all-date buckets', () => {
      const surface = resolveTaskListSurface('org-tasks-completed')

      expect(get(surface, 'title')).toBe('Completed')
      expect(get(surface, 'emptyMessage')).toBe(GENERIC_EMPTY)
      expect(get(surface, 'query')).toEqual({})
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'canAddTask')).toBe(false)
    })
  })

  describe('inbox', () => {
    it('returns Inbox chrome with all-date buckets', () => {
      const surface = resolveTaskListSurface('org-tasks-inbox')

      expect(get(surface, 'title')).toBe('Inbox')
      expect(get(surface, 'emptyTitle')).toBe('All tasks are completed')
      expect(get(surface, 'emptyMessage')).toBe('Take it easy')
      expect(get(surface, 'query')).toEqual({})
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(true)
    })
  })

  describe('sharedInbox', () => {
    it('returns Shared Inbox chrome on the sharedInbox source', () => {
      const surface = resolveTaskListSurface('org-tasks-shared-inbox')

      expect(get(surface, 'title')).toBe('Shared Inbox')
      expect(get(surface, 'emptyMessage')).toBe('Nothing shared with you yet')
      expect(get(surface, 'query')).toEqual({})
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('sharedInbox')
      expect(get(surface, 'canAddTask')).toBe(false)
    })
  })

  describe('tag', () => {
    it('omits title and uses all-date buckets', () => {
      const surface = resolveTaskListSurface('org-tasks-tag')

      expect(get(surface, 'title')).toBeUndefined()
      expect(get(surface, 'emptyMessage')).toBe(GENERIC_EMPTY)
      expect(get(surface, 'query')).toEqual({})
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'canAddTask')).toBe(true)
    })
  })

  describe('team', () => {
    it('omits title and uses all-date buckets', () => {
      const surface = resolveTaskListSurface('tasks')

      expect(get(surface, 'title')).toBeUndefined()
      expect(get(surface, 'emptyMessage')).toBe(GENERIC_EMPTY)
      expect(get(surface, 'query')).toEqual({})
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'canAddTask')).toBe(true)
    })

    it('treats the team edit route as the same list surface', () => {
      const surface = resolveTaskListSurface('edit-task')

      expect(get(surface, 'title')).toBeUndefined()
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
    })
  })
})
