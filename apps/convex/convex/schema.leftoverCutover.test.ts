import { describe, expect, it } from 'vitest'
import { get, keys } from 'lodash'
import schema from './schema'

const objectFields = (validator: unknown): Record<string, unknown> =>
  (get(validator, 'fields') as Record<string, unknown> | undefined) ??
  (get(validator, ['fieldType', 'fields']) as Record<string, unknown> | undefined) ??
  {}

describe('tasks schema leftover cutover', () => {
  it('declares the domain Task destination and leftover keys until kickoff can still read them', () => {
    const taskFields = objectFields(get(schema, ['tables', 'tasks', 'validator']))
    expect(keys(taskFields)).toContain('tracking')
    expect(keys(taskFields)).toContain('habit')
    expect(keys(taskFields)).toContain('isTemplate')

    const recurrenceFields = objectFields(get(taskFields, 'recurrence'))
    expect(keys(recurrenceFields)).toContain('exceptionOccurrences')
    expect(keys(recurrenceFields)).toContain('exceptionDates')
    expect(keys(recurrenceFields)).toContain('skipBefore')
  })
})
