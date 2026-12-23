import { describe, expect, it } from 'vitest'
import { QUERY_AS_OF_STEP_MS, flooredQueryAsOfMs } from '../query-as-of'

describe('flooredQueryAsOfMs', () => {
  it('floors to the quarter hour, so every time in a quarter hour asks with the same args', () => {
    const quarter = Date.UTC(2026, 10, 25, 22, 45)
    expect(flooredQueryAsOfMs(quarter)).toBe(quarter)
    expect(flooredQueryAsOfMs(quarter + QUERY_AS_OF_STEP_MS - 1)).toBe(quarter)
    expect(flooredQueryAsOfMs(quarter + QUERY_AS_OF_STEP_MS)).toBe(quarter + QUERY_AS_OF_STEP_MS)
  })

  it('lands on local midnight in a quarter-hour offset zone (Kathmandu, +05:45)', () => {
    const kathmanduMidnight = Date.UTC(2026, 10, 25, 18, 15)
    expect(flooredQueryAsOfMs(kathmanduMidnight + 1)).toBe(kathmanduMidnight)
  })
})
