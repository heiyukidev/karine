import { describe, expect, it } from 'vitest'
import { forEach, get } from 'lodash'
import {
  ALL_DATE_BUCKETS,
  bindTaskListSurface,
  DUE_BEFORE_TOMORROW,
  NEXT_7_DAYS,
  TODAY_BUCKETS,
  resolveTaskListPipelineConfig,
  resolveTaskListSurface,
} from '../pipeline'

const WEB_EMPTY = 'You have nothing here, go out and enjoy nature.'
const SHARED_INBOX_EMPTY = 'Nothing shared with you yet'

describe('resolveTaskListPipelineConfig', () => {
  it('maps today to the Today buckets and due-before-tomorrow filter', () => {
    expect(resolveTaskListPipelineConfig('today')).toEqual({
      buckets: TODAY_BUCKETS,
      filters: [DUE_BEFORE_TOMORROW],
    })
  })

  it('maps next7Days to a flat Next-7-days filter pipeline', () => {
    expect(resolveTaskListPipelineConfig('next7Days')).toEqual({
      filters: [NEXT_7_DAYS.match],
      flat: true,
    })
  })

  it('maps allDates to the all-date buckets', () => {
    expect(resolveTaskListPipelineConfig('allDates')).toEqual({
      buckets: ALL_DATE_BUCKETS,
    })
  })

  it('maps flat to a flat pipeline', () => {
    expect(resolveTaskListPipelineConfig('flat')).toEqual({ flat: true })
  })
})

describe('resolveTaskListSurface', () => {
  describe("chrome 'web'", () => {
    it('maps today to Today chrome, skipDueDateFilter, bucketed Today pipeline, and canAdd', () => {
      const surface = resolveTaskListSurface('today', 'web')

      expect(get(surface, 'title')).toBe('Today')
      expect(get(surface, 'emptyMessage')).toBe(WEB_EMPTY)
      expect(get(surface, 'skipDueDateFilter')).toBe(true)
      expect(get(surface, 'pipelineKind')).toBe('today')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(true)
    })

    it('maps next7Days to Next 7 days chrome, skipDueDateFilter, and a flat view', () => {
      const surface = resolveTaskListSurface('next7Days', 'web')

      expect(get(surface, 'title')).toBe('Next 7 days')
      expect(get(surface, 'emptyMessage')).toBe(WEB_EMPTY)
      expect(get(surface, 'skipDueDateFilter')).toBe(true)
      expect(get(surface, 'pipelineKind')).toBe('next7Days')
      expect(get(surface, 'view')).toBe('flat')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(true)
    })

    it('maps archived to Archive chrome with bucketed allDates and no add', () => {
      const surface = resolveTaskListSurface('archived', 'web')

      expect(get(surface, 'title')).toBe('Archive')
      expect(get(surface, 'emptyMessage')).toBe(WEB_EMPTY)
      expect(get(surface, 'skipDueDateFilter')).toBe(false)
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(false)
    })

    it('maps completed to Completed chrome with bucketed allDates and no add', () => {
      const surface = resolveTaskListSurface('completed', 'web')

      expect(get(surface, 'title')).toBe('Completed')
      expect(get(surface, 'emptyMessage')).toBe(WEB_EMPTY)
      expect(get(surface, 'skipDueDateFilter')).toBe(false)
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(false)
    })

    it('maps sharedInbox to Shared Inbox chrome, bucketed allDates, and no add', () => {
      const surface = resolveTaskListSurface('sharedInbox', 'web')

      expect(get(surface, 'title')).toBe('Shared Inbox')
      expect(get(surface, 'emptyMessage')).toBe(SHARED_INBOX_EMPTY)
      expect(get(surface, 'skipDueDateFilter')).toBe(false)
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('sharedInbox')
      expect(get(surface, 'canAddTask')).toBe(false)
    })

    it('maps inbox to Inbox chrome with bucketed allDates and canAdd', () => {
      const surface = resolveTaskListSurface('inbox', 'web')

      expect(get(surface, 'title')).toBe('Inbox')
      expect(get(surface, 'emptyTitle')).toBe('All tasks are completed')
      expect(get(surface, 'emptyMessage')).toBe('Take it easy')
      expect(get(surface, 'skipDueDateFilter')).toBe(false)
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(true)
    })

    it('maps tag, team, and dashboard to untitled bucketed allDates with canAdd', () => {
      const kinds = ['tag', 'team', 'dashboard'] as const

      forEach(kinds, (kind) => {
        const surface = resolveTaskListSurface(kind, 'web')

        expect(get(surface, 'title')).toBeUndefined()
        expect(get(surface, 'emptyMessage')).toBe(WEB_EMPTY)
        expect(get(surface, 'skipDueDateFilter')).toBe(false)
        expect(get(surface, 'pipelineKind')).toBe('allDates')
        expect(get(surface, 'view')).toBe('bucketed')
        expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
        expect(get(surface, 'canAddTask')).toBe(true)
      })
    })
  })

  describe("chrome 'mobile'", () => {
    it('maps today to Today chrome, skipDueDateFilter, and the Today pipeline', () => {
      const surface = resolveTaskListSurface('today', 'mobile')

      expect(get(surface, 'title')).toBe('Today')
      expect(get(surface, 'emptyMessage')).toBe('No tasks for today')
      expect(get(surface, 'skipDueDateFilter')).toBe(true)
      expect(get(surface, 'pipelineKind')).toBe('today')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(true)
    })

    it('maps next7Days to Next 7 days chrome and a flat Next-7-days pipeline', () => {
      const surface = resolveTaskListSurface('next7Days', 'mobile')

      expect(get(surface, 'title')).toBe('Next 7 days')
      expect(get(surface, 'emptyMessage')).toBe('No tasks in the next 7 days')
      expect(get(surface, 'skipDueDateFilter')).toBe(true)
      expect(get(surface, 'pipelineKind')).toBe('next7Days')
      expect(get(surface, 'view')).toBe('flat')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(true)
    })

    it('maps archived to Archive chrome with a flat pipeline and no add', () => {
      const surface = resolveTaskListSurface('archived', 'mobile')

      expect(get(surface, 'title')).toBe('Archive')
      expect(get(surface, 'emptyMessage')).toBe('No archived tasks')
      expect(get(surface, 'skipDueDateFilter')).toBe(false)
      expect(get(surface, 'pipelineKind')).toBe('flat')
      expect(get(surface, 'view')).toBe('flat')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(false)
    })

    it('maps completed to Completed chrome with a flat pipeline and no add', () => {
      const surface = resolveTaskListSurface('completed', 'mobile')

      expect(get(surface, 'title')).toBe('Completed')
      expect(get(surface, 'emptyMessage')).toBe('No completed tasks')
      expect(get(surface, 'skipDueDateFilter')).toBe(false)
      expect(get(surface, 'pipelineKind')).toBe('flat')
      expect(get(surface, 'view')).toBe('flat')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(false)
    })

    it('maps sharedInbox to Shared Inbox chrome with a flat pipeline and no add', () => {
      const surface = resolveTaskListSurface('sharedInbox', 'mobile')

      expect(get(surface, 'title')).toBe('Shared Inbox')
      expect(get(surface, 'emptyMessage')).toBe(SHARED_INBOX_EMPTY)
      expect(get(surface, 'skipDueDateFilter')).toBe(false)
      expect(get(surface, 'pipelineKind')).toBe('flat')
      expect(get(surface, 'view')).toBe('flat')
      expect(get(surface, 'dataSource')).toBe('sharedInbox')
      expect(get(surface, 'canAddTask')).toBe(false)
    })

    it('maps inbox to Inbox chrome with bucketed allDates', () => {
      const surface = resolveTaskListSurface('inbox', 'mobile')

      expect(get(surface, 'title')).toBe('Inbox')
      expect(get(surface, 'emptyMessage')).toBeUndefined()
      expect(get(surface, 'skipDueDateFilter')).toBe(false)
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(true)
    })

    it('maps tag to untitled chrome with tag empty copy and bucketed allDates', () => {
      const surface = resolveTaskListSurface('tag', 'mobile')

      expect(get(surface, 'title')).toBeUndefined()
      expect(get(surface, 'emptyMessage')).toBe('No tasks with this tag')
      expect(get(surface, 'skipDueDateFilter')).toBe(false)
      expect(get(surface, 'pipelineKind')).toBe('allDates')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'canAddTask')).toBe(true)
    })

    it('maps team and dashboard to untitled chrome with no empty copy and bucketed allDates', () => {
      const kinds = ['team', 'dashboard'] as const

      forEach(kinds, (kind) => {
        const surface = resolveTaskListSurface(kind, 'mobile')

        expect(get(surface, 'title')).toBeUndefined()
        expect(get(surface, 'emptyMessage')).toBeUndefined()
        expect(get(surface, 'skipDueDateFilter')).toBe(false)
        expect(get(surface, 'pipelineKind')).toBe('allDates')
        expect(get(surface, 'view')).toBe('bucketed')
        expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
        expect(get(surface, 'canAddTask')).toBe(true)
      })
    })
  })
})

describe('bindTaskListSurface', () => {
  it('returns chrome plus query extras and attaches skipDueDateFilter', () => {
    const bound = bindTaskListSurface('today', 'web', () => ({ orgId: 'org_1' }))

    expect(get(bound, 'title')).toBe('Today')
    expect(get(bound, 'emptyMessage')).toBe(WEB_EMPTY)
    expect(get(bound, 'view')).toBe('bucketed')
    expect(get(bound, 'dataSource')).toBe('listForCurrentUser')
    expect(get(bound, 'pipelineKind')).toBe('today')
    expect(get(bound, 'canAddTask')).toBe(true)
    expect(get(bound, 'query')).toEqual({ orgId: 'org_1', skipDueDateFilter: true })
    expect(get(bound, 'pipelineConfig')).toEqual({
      buckets: TODAY_BUCKETS,
      filters: [DUE_BEFORE_TOMORROW],
    })
  })

  it('leaves query extras unchanged when chrome does not skip due dates', () => {
    const bound = bindTaskListSurface('inbox', 'web', () => ({ orgId: 'org_1' }))

    expect(get(bound, 'query')).toEqual({ orgId: 'org_1' })
    expect(get(bound, 'skipDueDateFilter')).toBe(false)
  })

  it('does not attach skipDueDateFilter onto a non-object query port result', () => {
    const bound = bindTaskListSurface('today', 'mobile', () => 'skip' as const)

    expect(get(bound, 'query')).toBe('skip')
    expect(get(bound, 'title')).toBe('Today')
  })
})
