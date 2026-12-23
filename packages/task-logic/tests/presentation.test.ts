import { describe, expect, it } from 'vitest'
import { get } from 'lodash'
import { Priority } from '@karine/types'
import { themes } from '@karine/design-tokens'
import * as pipeline from '../pipeline'

describe('pipeline presentation', () => {
  it('does not export recurrence display helpers', () => {
    expect(get(pipeline, 'getRecurrenceDisplayText')).toBeUndefined()
    expect(get(pipeline, 'rruleToText')).toBeUndefined()
    expect(get(pipeline, 'recurrencePickerOptions')).toBeUndefined()
  })

  it('exports Priority chrome maps', () => {
    expect(typeof get(pipeline, 'getPriorityTextClass')).toBe('function')
    expect(get(pipeline, 'PRIORITY_BORDER_HEX_COLORS')).toBeDefined()
  })

  it('maps priorities to role-token text classes', () => {
    expect(pipeline.getPriorityTextClass(Priority.High)).toBe('text-priority-high')
    expect(pipeline.getPriorityTextClass(Priority.Medium)).toBe('text-priority-medium')
    expect(pipeline.getPriorityTextClass(Priority.Low)).toBe('text-priority-low')
    expect(pipeline.getPriorityTextClass(undefined)).toBe('text-priority-none')
  })

  it('priority hex colours are the dark-theme priority tokens', () => {
    expect(pipeline.PRIORITY_BORDER_HEX_COLORS).toEqual({
      [Priority.High]: themes.dark['priority-high'],
      [Priority.Medium]: themes.dark['priority-medium'],
      [Priority.Low]: themes.dark['priority-low'],
      [Priority.Neutral]: themes.dark['priority-none'],
    })
  })
})
