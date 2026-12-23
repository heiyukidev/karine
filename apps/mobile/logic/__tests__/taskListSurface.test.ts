import { describe, expect, it } from 'vitest'
import { get } from 'lodash'
import { ALL_DATE_BUCKETS, DUE_BEFORE_TOMORROW, NEXT_7_DAYS, TODAY_BUCKETS } from '@karine/task-logic/pipeline'
import { resolveTaskListSurface } from '../taskListSurface'

const ORG = 'org_1'
const TAG = 'tag_1'
const TEAM = 'team_1'
const TEAM_IDS = ['team_a', 'team_b']

describe('resolveTaskListSurface', () => {
  describe('today', () => {
    it('returns Today chrome, due-today query, and the Today bucket pipeline', () => {
      const surface = resolveTaskListSurface({
        context: { type: 'today' },
        orgId: ORG,
      })

      expect(get(surface, 'title')).toBe('Today')
      expect(get(surface, 'emptyMessage')).toBe('No tasks for today')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'query')).toEqual({
        orgId: ORG,
        status: 'active',
        skipDueDateFilter: true,
      })
      expect(get(surface, 'pipelineConfig')).toEqual({
        buckets: TODAY_BUCKETS,
        filters: [DUE_BEFORE_TOMORROW],
      })
    })
  })

  describe('next7Days', () => {
    it('returns Next 7 days chrome, due-window query, and a flat Next-7-days pipeline', () => {
      const surface = resolveTaskListSurface({
        context: { type: 'next7Days' },
        orgId: ORG,
      })

      expect(get(surface, 'title')).toBe('Next 7 days')
      expect(get(surface, 'emptyMessage')).toBe('No tasks in the next 7 days')
      expect(get(surface, 'view')).toBe('flat')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'query')).toEqual({
        orgId: ORG,
        status: 'active',
        skipDueDateFilter: true,
      })
      expect(get(surface, 'pipelineConfig')).toEqual({
        filters: [NEXT_7_DAYS.match],
        flat: true,
      })
    })
  })

  describe('archived', () => {
    it('returns Archive chrome and a flat archived query', () => {
      const surface = resolveTaskListSurface({
        context: { type: 'archived' },
        orgId: ORG,
      })

      expect(get(surface, 'title')).toBe('Archive')
      expect(get(surface, 'emptyMessage')).toBe('No archived tasks')
      expect(get(surface, 'view')).toBe('flat')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'query')).toEqual({ orgId: ORG, status: 'archived' })
      expect(get(surface, 'pipelineConfig')).toEqual({ flat: true })
    })
  })

  describe('completed', () => {
    it('returns Completed chrome and a flat completed query', () => {
      const surface = resolveTaskListSurface({
        context: { type: 'completed' },
        orgId: ORG,
      })

      expect(get(surface, 'title')).toBe('Completed')
      expect(get(surface, 'emptyMessage')).toBe('No completed tasks')
      expect(get(surface, 'view')).toBe('flat')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'query')).toEqual({ orgId: ORG, status: 'completed' })
      expect(get(surface, 'pipelineConfig')).toEqual({ flat: true })
    })
  })

  describe('sharedInbox', () => {
    it('returns Shared Inbox chrome on the sharedInbox source as a pipeline peer', () => {
      const surface = resolveTaskListSurface({
        context: { type: 'sharedInbox' },
        orgId: ORG,
      })

      expect(get(surface, 'title')).toBe('Shared Inbox')
      expect(get(surface, 'emptyMessage')).toBe('Nothing shared with you yet')
      expect(get(surface, 'view')).toBe('flat')
      expect(get(surface, 'dataSource')).toBe('sharedInbox')
      expect(get(surface, 'query')).toEqual({ status: 'active' })
      expect(get(surface, 'pipelineConfig')).toEqual({ flat: true })
    })
  })

  describe('tag', () => {
    it('omits title, filters by tag, and uses all date buckets', () => {
      const surface = resolveTaskListSurface({
        context: { type: 'tag', tagId: TAG },
        orgId: ORG,
      })

      expect(get(surface, 'title')).toBeUndefined()
      expect(get(surface, 'emptyMessage')).toBe('No tasks with this tag')
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'query')).toEqual({
        orgId: ORG,
        status: 'active',
        tagIds: [TAG],
      })
      expect(get(surface, 'pipelineConfig')).toEqual({ buckets: ALL_DATE_BUCKETS })
    })

    it('omits tagIds when the tag id is empty', () => {
      const surface = resolveTaskListSurface({
        context: { type: 'tag', tagId: '' },
        orgId: ORG,
      })

      expect(get(surface, 'query')).toEqual({
        orgId: ORG,
        status: 'active',
        tagIds: undefined,
      })
    })
  })

  describe('dashboard', () => {
    it('omits title and empty copy, and queries dashboard team ids with all date buckets', () => {
      const surface = resolveTaskListSurface({
        context: { type: 'dashboard', filterId: 'dash_1' },
        orgId: ORG,
        dashboardTeamIds: TEAM_IDS,
      })

      expect(get(surface, 'title')).toBeUndefined()
      expect(get(surface, 'emptyMessage')).toBeUndefined()
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'query')).toEqual({
        orgId: ORG,
        status: 'active',
        teamIds: TEAM_IDS,
      })
      expect(get(surface, 'pipelineConfig')).toEqual({ buckets: ALL_DATE_BUCKETS })
    })
  })

  describe('team', () => {
    it('omits title and empty copy, and queries the team with all date buckets', () => {
      const surface = resolveTaskListSurface({
        context: { type: 'team', teamId: TEAM },
        orgId: ORG,
      })

      expect(get(surface, 'title')).toBeUndefined()
      expect(get(surface, 'emptyMessage')).toBeUndefined()
      expect(get(surface, 'view')).toBe('bucketed')
      expect(get(surface, 'dataSource')).toBe('listForCurrentUser')
      expect(get(surface, 'query')).toEqual({
        teamIds: [TEAM],
        status: 'active',
      })
      expect(get(surface, 'pipelineConfig')).toEqual({ buckets: ALL_DATE_BUCKETS })
    })

    it('skips the query when the team id is empty', () => {
      const surface = resolveTaskListSurface({
        context: { type: 'team', teamId: '' },
        orgId: ORG,
      })

      expect(get(surface, 'query')).toBe('skip')
      expect(get(surface, 'pipelineConfig')).toEqual({ buckets: ALL_DATE_BUCKETS })
    })
  })
})
