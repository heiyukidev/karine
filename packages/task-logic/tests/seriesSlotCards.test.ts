import { get, map } from 'lodash'
import { describe, expect, it } from 'vitest'
import { expandSeriesSlotCards } from '../pipeline'

const DAY_MS = 86_400_000
const nowMs = Date.parse('2026-11-06T09:00:00.000Z')
const slotIn = (days: number) => Date.parse('2026-11-06T18:00:00.000Z') + days * DAY_MS

const head = (overrides: Record<string, unknown> = {}, recurrence: Record<string, unknown> = {}) => ({
  _id: 'root',
  teamId: 'team_1',
  title: 'Water the plants',
  status: 'active',
  dueTime: slotIn(-14),
  tracking: { trackingIntervals: [{ startAt: slotIn(-14) }] },
  recurrence: { rrule: 'FREQ=WEEKLY', timezone: 'UTC', isActive: true, ...recurrence },
  ...overrides,
})

const dueTimes = (cards: unknown[]) => map(cards, (card) => get(card, 'dueTime'))

describe('expandSeriesSlotCards', () => {
  it('builds cards on the Series rule with Virtual occurrence ids', () => {
    const cards = expandSeriesSlotCards({ heads: [head()], members: [], nowMs })

    expect(dueTimes(cards)).toEqual([slotIn(0)])
    expect(get(cards, [0, '_id'])).toBe(`root::${slotIn(0)}`)
    expect(get(cards, [0, 'title'])).toBe('Water the plants')
  })

  it('moves past a slot whose window has closed', () => {
    const cards = expandSeriesSlotCards({ heads: [head({ dueTime: slotIn(-21) })], members: [], nowMs: slotIn(-3) })

    expect(dueTimes(cards)).toEqual([slotIn(0)])
  })

  it('lists a week of daily slots', () => {
    const rule = { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true }
    const cards = expandSeriesSlotCards({ heads: [head({ recurrence: rule })], members: [], nowMs })

    expect(dueTimes(cards)).toEqual(map([0, 1, 2, 3, 4, 5, 6], slotIn))
  })

  it('skips a slot on the exception list', () => {
    const cards = expandSeriesSlotCards({
      heads: [head({}, { exceptionOccurrences: [slotIn(7)] })],
      members: [],
      nowMs,
    })

    expect(dueTimes(cards)).not.toContain(slotIn(7))
  })

  it('drops a slot a persisted Series member already holds', () => {
    const member = {
      _id: 'member',
      status: 'active',
      dueTime: slotIn(7),
      recurrence: { rootTaskId: 'root', rrule: 'FREQ=WEEKLY', timezone: 'UTC' },
    }

    expect(dueTimes(expandSeriesSlotCards({ heads: [head()], members: [member], nowMs }))).not.toContain(slotIn(7))
  })

  it.each([
    ['an archived head', head({ status: 'archived' })],
    ['a completed head', head({ status: 'completed' })],
    ['a paused Series', head({}, { isActive: false })],
    ['a head with no due time', head({ dueTime: undefined })],
  ])('builds nothing for %s', (_label, row) => {
    expect(expandSeriesSlotCards({ heads: [row], members: [], nowMs })).toEqual([])
  })
})
