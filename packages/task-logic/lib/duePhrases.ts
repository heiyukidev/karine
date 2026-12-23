import { concat, map } from 'lodash'

export const DUE_WEEKDAYS = [
  { name: 'monday', rrule: 'MO', luxonWeekday: 1 },
  { name: 'tuesday', rrule: 'TU', luxonWeekday: 2 },
  { name: 'wednesday', rrule: 'WE', luxonWeekday: 3 },
  { name: 'thursday', rrule: 'TH', luxonWeekday: 4 },
  { name: 'friday', rrule: 'FR', luxonWeekday: 5 },
  { name: 'saturday', rrule: 'SA', luxonWeekday: 6 },
  { name: 'sunday', rrule: 'SU', luxonWeekday: 7 },
] as const

/** Capture NLP + composer token detection. Overlay extras stay out. */
export const CORE_DUE_PHRASES: readonly string[] = concat(
  map(DUE_WEEKDAYS, (day) => `next ${day.name}`),
  ['next week', 'tomorrow', 'today'],
  map(DUE_WEEKDAYS, (day) => day.name),
)

/** Overlay-only heads. Capture NLP must not learn these. */
export const OVERLAY_DUE_EXTRA_HEADS: readonly string[] = ['tonight', 'this weekend', 'weekend']

/** Overlay-only clear queries. Capture NLP must not learn these. */
export const OVERLAY_DUE_CLEAR_PHRASES: readonly string[] = ['no date', 'none', 'clear']

/** Composer token detection: core + overlay extra heads + clear queries. */
export const COMPOSER_DUE_PHRASES: readonly string[] = concat(
  CORE_DUE_PHRASES,
  OVERLAY_DUE_EXTRA_HEADS,
  OVERLAY_DUE_CLEAR_PHRASES,
)
