import { Priority } from '@karine/types'
import { DateTime } from 'luxon'
import { map } from 'lodash'
import { describe, expect, it } from 'vitest'
import { planAddTaskTitleMarks } from '../capture'

const TIMEZONE = 'Europe/Paris'
const NOW = DateTime.fromObject({ year: 2026, month: 10, day: 25, hour: 12 }, { zone: TIMEZONE })

const tags = [{ id: 'paperwork', title: 'Paperwork' }]
const lists = [
  { id: 'inbox', name: 'Inbox' },
  { id: 'project', name: 'Project' },
]

const plan = (title: string) =>
  planAddTaskTitleMarks({
    title,
    tags,
    lists,
    nowMs: NOW.toMillis(),
    timezone: TIMEZONE,
  })

describe('planAddTaskTitleMarks', () => {
  it('paints tag, priority, list, and today, and keeps the words', () => {
    const result = plan('#Paperwork !High ~Project Love diva today')
    expect(map(result.marks, 'kind')).toEqual(['tag', 'priority', 'list', 'due'])
    expect(result.remainder).toBe('Love diva')
    expect(result.priority).toBe(Priority.High)
    expect(result.tagIds).toEqual(['paperwork'])
    expect(result.teamId).toBe('project')
    expect(result.dueTimeMs).toBe(NOW.startOf('day').toMillis())
  })

  it('accepts the caret list token', () => {
    const result = plan('Note ^Inbox')
    expect(map(result.marks, 'kind')).toEqual(['list'])
    expect(result.teamId).toBe('inbox')
    expect(result.remainder).toBe('Note')
  })

  it('leaves an unknown hash in the words', () => {
    const result = plan('Buy milk #Missing')
    expect(result.marks).toEqual([])
    expect(result.remainder).toBe('Buy milk #Missing')
  })

  it('returns the title unchanged when nothing parses', () => {
    const result = plan('Love diva')
    expect(result.marks).toEqual([])
    expect(result.remainder).toBe('Love diva')
    expect(result.priority).toBeUndefined()
    expect(result.dueTimeMs).toBeUndefined()
  })
})
