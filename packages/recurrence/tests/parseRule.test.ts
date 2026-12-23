import { parseRruleFrequency } from '@karine/types/series'
import { forEach } from 'lodash'
import { describe, expect, it } from 'vitest'
import { parseRule } from '../index'

describe('parseRule', () => {
  it('parses daily rule', () => {
    const parsed = parseRule('FREQ=DAILY;INTERVAL=2')
    expect(parsed?.freq).toBe('daily')
    expect(parsed?.interval).toBe(2)
  })

  it('reads the same FREQ and INTERVAL as parseRruleFrequency for known-good rules', () => {
    const knownGood: Array<{ rrule: string; freq: string; interval: number }> = [
      { rrule: 'FREQ=DAILY', freq: 'daily', interval: 1 },
      { rrule: 'FREQ=WEEKLY', freq: 'weekly', interval: 1 },
      { rrule: 'FREQ=MONTHLY', freq: 'monthly', interval: 1 },
      { rrule: 'FREQ=YEARLY', freq: 'yearly', interval: 1 },
      { rrule: 'FREQ=HOURLY', freq: 'hourly', interval: 1 },
      { rrule: 'FREQ=MINUTELY', freq: 'minutely', interval: 1 },
      { rrule: 'FREQ=MONTHLY;INTERVAL=3', freq: 'monthly', interval: 3 },
    ]
    forEach(knownGood, ({ rrule, freq, interval }) => {
      expect(parseRruleFrequency(rrule)).toEqual({ freq, interval })
      expect(parseRule(rrule)).toMatchObject({ freq, interval })
    })
  })

  it('parses weekly BYDAY', () => {
    const parsed = parseRule('FREQ=WEEKLY;BYDAY=MO,WE;WKST=SU')
    expect(parsed?.freq).toBe('weekly')
    expect(parsed?.byDay).toEqual(expect.arrayContaining(['MO', 'WE']))
    expect(parsed?.wkst).toBe('SU')
  })

  it('parses monthly parts', () => {
    const parsed = parseRule('FREQ=MONTHLY;BYMONTH=3,6;BYMONTHDAY=15')
    expect(parsed?.freq).toBe('monthly')
    expect(parsed?.byMonth).toEqual(expect.arrayContaining([3, 6]))
    expect(parsed?.byMonthDay).toEqual(expect.arrayContaining([15]))
  })

  it('returns null on invalid input', () => {
    expect(parseRule('not-an-rrule')).toBeNull()
  })
})
