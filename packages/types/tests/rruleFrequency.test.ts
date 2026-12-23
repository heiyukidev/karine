import { forEach } from 'lodash'
import { describe, expect, it } from 'vitest'
import { parseRruleFrequency } from '../series'

const KNOWN_GOOD: Array<{ rrule: string; freq: string; interval: number }> = [
  { rrule: 'FREQ=DAILY', freq: 'daily', interval: 1 },
  { rrule: 'FREQ=WEEKLY', freq: 'weekly', interval: 1 },
  { rrule: 'FREQ=MONTHLY', freq: 'monthly', interval: 1 },
  { rrule: 'FREQ=YEARLY', freq: 'yearly', interval: 1 },
  { rrule: 'FREQ=HOURLY', freq: 'hourly', interval: 1 },
  { rrule: 'FREQ=MINUTELY', freq: 'minutely', interval: 1 },
  { rrule: 'FREQ=MONTHLY;INTERVAL=3', freq: 'monthly', interval: 3 },
]

describe('parseRruleFrequency', () => {
  it('reads FREQ and INTERVAL from known-good Recurrence rules', () => {
    forEach(KNOWN_GOOD, ({ rrule, freq, interval }) => {
      expect(parseRruleFrequency(rrule)).toEqual({ freq, interval })
    })
  })
})
