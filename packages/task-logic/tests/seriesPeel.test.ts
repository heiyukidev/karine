import { assign, cloneDeep, isEqual } from 'lodash'
import { describe, expect, it } from 'vitest'
import { peelSeries, type SeriesPeelInput } from '../series-peel'

const base = (): SeriesPeelInput => ({
  rootId: 'root-1',
  phase: 'active',
  googleLinked: false,
  capped: false,
  freq: 'daily',
  interval: 1,
  hasOpenSlot: true,
  rruleIntact: true,
  alreadyPeeled: false,
  headTaskId: 'head-1',
})

const series = (patch: Partial<SeriesPeelInput> = {}): SeriesPeelInput => assign(base(), patch)

const peeled = (phase: 'active' | 'ended', freq: 'daily' | 'weekly' | 'monthly' | 'yearly', interval: number) => ({
  kind: 'peel',
  rootId: 'root-1',
  habit: {
    target: 1,
    phase,
    period: { freq, interval },
    checks: [],
  },
  link: { taskId: 'head-1', counting: false },
  head: { recurrenceStripped: true, trackingStripped: true },
  reminders: [],
})

const expectSameInput = (input: SeriesPeelInput) => {
  const before = cloneDeep(input)
  const result = peelSeries(input)
  expect(isEqual(input, before)).toBe(true)
  return result
}

describe('peelSeries', () => {
  it('stays archived before later stay reasons', () => {
    const input = series({ phase: 'archived', googleLinked: true, capped: true, freq: 'subdaily' })
    expect(expectSameInput(input)).toEqual({ kind: 'stay', reason: 'archived' })
  })

  it('stays when the series is Google-linked', () => {
    expect(peelSeries(series({ googleLinked: true, capped: true, freq: 'subdaily' }))).toEqual({
      kind: 'stay',
      reason: 'google_linked',
    })
  })

  it('stays when the series is capped', () => {
    expect(peelSeries(series({ capped: true }))).toEqual({ kind: 'stay', reason: 'capped' })
  })

  it('stays when the series is sub-daily', () => {
    expect(peelSeries(series({ freq: 'subdaily', hasOpenSlot: true }))).toEqual({
      kind: 'stay',
      reason: 'subdaily',
    })
  })

  it('stays when an active series has no open slot', () => {
    expect(peelSeries(series({ phase: 'active', hasOpenSlot: false, rruleIntact: true }))).toEqual({
      kind: 'stay',
      reason: 'no_open_slot',
    })
  })

  it('stays when a paused series has no intact RRULE', () => {
    expect(peelSeries(series({ phase: 'paused', rruleIntact: false, hasOpenSlot: true }))).toEqual({
      kind: 'stay',
      reason: 'rrule_not_intact',
    })
  })

  it('peels a paused series into an ended habit with no checks and a non-counting link', () => {
    const input = series({ phase: 'paused', hasOpenSlot: false, rruleIntact: true })
    expect(expectSameInput(input)).toEqual(peeled('ended', 'daily', 1))
  })

  it('peels an active series with an open slot into an active habit', () => {
    const input = series({ phase: 'active', hasOpenSlot: true, rruleIntact: false })
    expect(expectSameInput(input)).toEqual(peeled('active', 'daily', 1))
  })

  it('peels a weekly series with interval 2', () => {
    expect(peelSeries(series({ freq: 'weekly', interval: 2 }))).toEqual(peeled('active', 'weekly', 2))
  })

  it('peels a monthly series with interval 3', () => {
    expect(peelSeries(series({ freq: 'monthly', interval: 3 }))).toEqual(peeled('active', 'monthly', 3))
  })

  it('returns already_peeled on a second call when alreadyPeeled is true', () => {
    const input = series()
    expect(peelSeries(input)).toEqual(peeled('active', 'daily', 1))
    const again = series({ alreadyPeeled: true, phase: 'archived', googleLinked: true })
    expect(expectSameInput(again)).toEqual({ kind: 'already_peeled', rootId: 'root-1' })
  })
})
