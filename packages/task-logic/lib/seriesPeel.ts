import { cloneDeep, pick } from 'lodash'

export type SeriesPhase = 'active' | 'paused' | 'archived'

export type SeriesFreq = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'subdaily'

export type PeelPeriodFreq = Exclude<SeriesFreq, 'subdaily'>

export type SeriesPeelInput = {
  rootId: string
  phase: SeriesPhase
  googleLinked: boolean
  capped: boolean
  freq: SeriesFreq
  interval: number
  hasOpenSlot: boolean
  rruleIntact: boolean
  alreadyPeeled: boolean
  headTaskId: string
}

export type SeriesStayReason =
  | 'archived'
  | 'google_linked'
  | 'capped'
  | 'subdaily'
  | 'no_open_slot'
  | 'rrule_not_intact'

export type PeeledHabit = {
  target: 1
  phase: 'active' | 'ended'
  period: {
    freq: PeelPeriodFreq
    interval: number
  }
  checks: []
}

export type SeriesPeelResult =
  | { kind: 'stay'; reason: SeriesStayReason }
  | { kind: 'already_peeled'; rootId: string }
  | {
      kind: 'peel'
      rootId: string
      habit: PeeledHabit
      link: { taskId: string; counting: false }
      head: { recurrenceStripped: true; trackingStripped: true }
      reminders: []
    }

export const peelSeries = (series: SeriesPeelInput): SeriesPeelResult => {
  const source = cloneDeep(series)

  if (source.alreadyPeeled) {
    return { kind: 'already_peeled', rootId: source.rootId }
  }

  if (source.phase === 'archived') {
    return { kind: 'stay', reason: 'archived' }
  }

  if (source.googleLinked) {
    return { kind: 'stay', reason: 'google_linked' }
  }

  if (source.capped) {
    return { kind: 'stay', reason: 'capped' }
  }

  if (source.freq === 'subdaily') {
    return { kind: 'stay', reason: 'subdaily' }
  }

  if (source.phase === 'active' && source.hasOpenSlot === false) {
    return { kind: 'stay', reason: 'no_open_slot' }
  }

  if (source.phase === 'paused' && source.rruleIntact === false) {
    return { kind: 'stay', reason: 'rrule_not_intact' }
  }

  const habitPhase = source.phase === 'paused' ? 'ended' : 'active'

  return {
    kind: 'peel',
    rootId: source.rootId,
    habit: {
      target: 1,
      phase: habitPhase,
      period: pick({ freq: source.freq, interval: source.interval }, 'freq', 'interval'),
      checks: [],
    },
    link: { taskId: source.headTaskId, counting: false },
    head: { recurrenceStripped: true, trackingStripped: true },
    reminders: [],
  }
}
