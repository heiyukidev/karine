import { DateTime } from 'luxon'
import { assign, find, map } from 'lodash'
import { describe, expect, it } from 'vitest'
import {
  applyComposerDuePatch,
  applyDueSchedule,
  composerDueChip,
  dueScheduleFormFromApply,
  formatDueScheduleCurrent,
  isDueScheduleRecurrenceSelected,
  parseDueScheduleQuery,
  planDueScheduleMonth,
  planDueSchedulePresets,
  planDueScheduleRecurrenceChoices,
  planDueScheduleSuggestions,
} from '../composer'
import { toDueTimeMs } from '../pipeline'

const TIMEZONE = 'Europe/Paris'
const NOW = DateTime.fromObject({ year: 2026, month: 9, day: 4, hour: 14, minute: 0, second: 0 }, { zone: TIMEZONE })
const CLOCK = { nowMs: NOW.toMillis(), timezone: TIMEZONE }

function midnight(year: number, month: number, day: number): number {
  return DateTime.fromObject({ year, month, day }, { zone: TIMEZONE }).startOf('day').toMillis()
}

function atHour(dayStartMs: number, hour: number, minute = 0): number {
  return DateTime.fromMillis(dayStartMs, { zone: TIMEZONE }).set({ hour, minute }).toMillis()
}

function dueApplyState(
  overrides: Partial<{
    query: string
    currentDueTimeMs: number | null
    currentRecurrenceRrule: string | null
  }> = {},
) {
  return assign(
    {
      query: '',
      clock: CLOCK,
      currentDueTimeMs: null as number | null,
      currentRecurrenceRrule: null as string | null,
    },
    overrides,
  )
}

function formDueTimeMs(applied: { hasDueDate: boolean; dueDate: Date; dueTime: Date }): number | null {
  return toDueTimeMs({
    hasDueDate: applied.hasDueDate,
    dueDate: applied.dueDate,
    dueTime: applied.dueTime,
    timezone: TIMEZONE,
  })
}

describe('planDueSchedulePresets', () => {
  it('uses Today, Tomorrow, this Saturday, next Monday, and No date on a Friday', () => {
    const presets = planDueSchedulePresets(CLOCK)
    expect(map(presets, (preset) => ({ key: preset.key, dueTimeMs: preset.dueTimeMs, hint: preset.hint }))).toEqual([
      { key: 'today', dueTimeMs: midnight(2026, 9, 4), hint: 'Fri' },
      { key: 'tomorrow', dueTimeMs: midnight(2026, 9, 5), hint: 'Sat' },
      { key: 'weekend', dueTimeMs: midnight(2026, 9, 5), hint: 'Sat' },
      { key: 'nextWeek', dueTimeMs: midnight(2026, 9, 7), hint: 'Mon 7 Sep' },
      { key: 'none', dueTimeMs: null, hint: '' },
    ])
  })

  it('keeps This weekend on Saturday as today, not next Saturday', () => {
    const saturday = DateTime.fromObject({ year: 2026, month: 9, day: 5, hour: 10 }, { zone: TIMEZONE })
    const weekend = find(planDueSchedulePresets({ nowMs: saturday.toMillis(), timezone: TIMEZONE }), {
      key: 'weekend',
    })
    expect(weekend?.dueTimeMs).toBe(midnight(2026, 9, 5))
  })
})

describe('parseDueScheduleQuery', () => {
  it('parses overlay extras Capture NLP does not: this weekend, time of day, no date', () => {
    expect(parseDueScheduleQuery({ query: 'this weekend', clock: CLOCK })?.dueTimeMs).toBe(midnight(2026, 9, 5))
    expect(parseDueScheduleQuery({ query: '4pm', clock: CLOCK })?.dueTimeMs).toBe(atHour(midnight(2026, 9, 4), 16))
    expect(parseDueScheduleQuery({ query: 'today at 8pm', clock: CLOCK })?.dueTimeMs).toBe(
      atHour(midnight(2026, 9, 4), 20),
    )
    expect(parseDueScheduleQuery({ query: 'tomorrow 17:00', clock: CLOCK })?.dueTimeMs).toBe(
      atHour(midnight(2026, 9, 5), 17),
    )
    expect(parseDueScheduleQuery({ query: 'no date', clock: CLOCK })).toEqual({
      dueTimeMs: null,
      recurrenceRrule: null,
      label: 'No date',
    })
  })

  it('keeps typed next week on Capture NLP (+7 days), not the Next week preset (Monday)', () => {
    expect(parseDueScheduleQuery({ query: 'next week', clock: CLOCK })?.dueTimeMs).toBe(midnight(2026, 9, 11))
  })

  it('combines Capture recurrence with overlay time', () => {
    const parsed = parseDueScheduleQuery({ query: 'tomorrow 4pm every week', clock: CLOCK })
    expect(parsed?.dueTimeMs).toBe(atHour(midnight(2026, 9, 5), 16))
    expect(parsed?.recurrenceRrule).toBe('FREQ=WEEKLY')
  })

  it('returns null for an empty or unmatched query', () => {
    expect(parseDueScheduleQuery({ query: '', clock: CLOCK })).toBeNull()
    expect(parseDueScheduleQuery({ query: '   ', clock: CLOCK })).toBeNull()
    expect(parseDueScheduleQuery({ query: 'banana', clock: CLOCK })).toBeNull()
  })
})

describe('planDueScheduleSuggestions', () => {
  it('puts the NLP hit first, then presets that keep the current time', () => {
    const currentDueTimeMs = atHour(midnight(2026, 9, 4), 9)
    const rows = planDueScheduleSuggestions({
      query: 'tomorrow',
      clock: CLOCK,
      currentDueTimeMs,
      currentRecurrenceRrule: 'FREQ=DAILY',
    })
    expect(rows[0]).toMatchObject({
      id: 'nlp',
      kind: 'nlp',
      dueTimeMs: midnight(2026, 9, 5),
      recurrenceRrule: null,
    })
    const tomorrow = find(rows, { id: 'tomorrow' })
    expect(tomorrow?.dueTimeMs).toBe(atHour(midnight(2026, 9, 5), 9))
    expect(tomorrow?.recurrenceRrule).toBe('FREQ=DAILY')
    const none = find(rows, { id: 'none' })
    expect(none?.dueTimeMs).toBeNull()
    expect(none?.recurrenceRrule).toBeNull()
  })
})

describe('planDueScheduleRecurrenceChoices', () => {
  it('labels weekly/monthly/yearly from the selected weekday', () => {
    const choices = planDueScheduleRecurrenceChoices({
      dueTimeMs: midnight(2026, 9, 4),
      clock: CLOCK,
    })
    expect(map(choices, 'label')).toEqual([
      'No recurrence',
      'Every day',
      'Every week on Fri',
      'Every weekday',
      'Every month on the 4',
      'Every year on 4 Sep',
    ])
    expect(find(choices, { id: 'weekly' })?.recurrenceRrule).toBe('FREQ=WEEKLY;BYDAY=FR')
  })
})

describe('formatDueScheduleCurrent', () => {
  it('shows No date when nothing is set', () => {
    expect(formatDueScheduleCurrent({ dueTimeMs: null, recurrenceRrule: 'FREQ=DAILY', clock: CLOCK })).toBe('No date')
  })

  it('uses the Due property row summary plus Recurrence', () => {
    expect(
      formatDueScheduleCurrent({
        dueTimeMs: midnight(2026, 9, 4),
        recurrenceRrule: null,
        clock: CLOCK,
      }),
    ).toBe('Today')
    expect(
      formatDueScheduleCurrent({
        dueTimeMs: atHour(midnight(2026, 9, 9), 16),
        recurrenceRrule: 'FREQ=DAILY',
        clock: CLOCK,
      }),
    ).toBe('09/09/2026 16:00 · Daily')
  })

  it('marks the Recurrence chip that matches the current rrule', () => {
    const choices = planDueScheduleRecurrenceChoices({
      dueTimeMs: midnight(2026, 9, 4),
      clock: CLOCK,
    })
    const daily = find(choices, { id: 'daily' })
    const none = find(choices, { id: 'none' })
    expect(daily && isDueScheduleRecurrenceSelected(daily, 'FREQ=DAILY')).toBe(true)
    expect(none && isDueScheduleRecurrenceSelected(none, 'FREQ=DAILY')).toBe(false)
    expect(none && isDueScheduleRecurrenceSelected(none, null)).toBe(true)
  })
})

describe('planDueScheduleMonth', () => {
  it('builds a Monday-start 42-cell grid for the anchor month', () => {
    const month = planDueScheduleMonth({ anchorMs: midnight(2026, 9, 4), clock: CLOCK })
    expect(month.heading).toBe('Sep 2026')
    expect(month.weekdays).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(month.cells).toHaveLength(42)
    expect(month.cells[0]?.dayStartMs).toBe(midnight(2026, 8, 31))
    const friday = find(month.cells, { dayStartMs: midnight(2026, 9, 4) })
    expect(friday).toMatchObject({ day: 4, inMonth: true, isToday: true })
  })
})

describe('dueScheduleFormFromApply', () => {
  it('round-trips day-level and timed dues through toDueTimeMs', () => {
    const day = dueScheduleFormFromApply({
      dueTimeMs: midnight(2026, 9, 5),
      recurrenceRrule: null,
      clock: CLOCK,
    })
    expect(day.hasDueDate).toBe(true)
    expect(
      toDueTimeMs({
        hasDueDate: day.hasDueDate,
        dueDate: day.dueDate,
        dueTime: day.dueTime,
        timezone: TIMEZONE,
      }),
    ).toBe(midnight(2026, 9, 5))

    const timedMs = atHour(midnight(2026, 9, 5), 16, 30)
    const timed = dueScheduleFormFromApply({
      dueTimeMs: timedMs,
      recurrenceRrule: 'FREQ=WEEKLY',
      clock: CLOCK,
    })
    expect(timed.recurrenceRrule).toBe('FREQ=WEEKLY')
    expect(
      toDueTimeMs({
        hasDueDate: timed.hasDueDate,
        dueDate: timed.dueDate,
        dueTime: timed.dueTime,
        timezone: TIMEZONE,
      }),
    ).toBe(timedMs)
  })

  it('clears due and Recurrence for No date', () => {
    const cleared = dueScheduleFormFromApply({ dueTimeMs: null, recurrenceRrule: 'FREQ=DAILY', clock: CLOCK })
    expect(cleared.hasDueDate).toBe(false)
    expect(cleared.recurrenceRrule).toBeNull()
  })
})

describe('applyDueSchedule', () => {
  it('enter commits the NLP hit', () => {
    const applied = applyDueSchedule(dueApplyState({ query: 'tomorrow 4pm', currentRecurrenceRrule: 'FREQ=DAILY' }), {
      type: 'enter',
    })
    expect(applied?.hasDueDate).toBe(true)
    expect(applied && formDueTimeMs(applied)).toBe(atHour(midnight(2026, 9, 5), 16))
    expect(applied?.recurrenceRrule).toBeNull()
  })

  it('enter returns null without a parse', () => {
    expect(applyDueSchedule(dueApplyState({ query: '' }), { type: 'enter' })).toBeNull()
    expect(applyDueSchedule(dueApplyState({ query: 'banana' }), { type: 'enter' })).toBeNull()
  })

  it('suggestion applies through the same form shape', () => {
    const suggestion = planDueScheduleSuggestions({
      query: '',
      clock: CLOCK,
      currentDueTimeMs: null,
      currentRecurrenceRrule: null,
    })[0]
    expect(suggestion).toBeDefined()
    const applied = applyDueSchedule(dueApplyState(), { type: 'suggestion', suggestion: suggestion! })
    expect(applied?.hasDueDate).toBe(true)
    expect(applied && formDueTimeMs(applied)).toBe(midnight(2026, 9, 4))
  })

  it('recurrence pins to the parsed or current day', () => {
    const applied = applyDueSchedule(dueApplyState({ query: 'tomorrow', currentDueTimeMs: midnight(2026, 9, 4) }), {
      type: 'recurrence',
      choice: { id: 'weekly', label: 'Every week on Sat', recurrenceRrule: 'FREQ=WEEKLY;BYDAY=SA' },
    })
    expect(applied?.recurrenceRrule).toBe('FREQ=WEEKLY;BYDAY=SA')
    expect(applied && formDueTimeMs(applied)).toBe(midnight(2026, 9, 5))
  })

  it('calendar pick keeps overlay time from the query, else the current due time', () => {
    const withQueryTime = applyDueSchedule(
      dueApplyState({
        query: '4pm',
        currentDueTimeMs: atHour(midnight(2026, 9, 4), 9),
        currentRecurrenceRrule: 'FREQ=DAILY',
      }),
      { type: 'calendar', dayStartMs: midnight(2026, 9, 10) },
    )
    expect(withQueryTime && formDueTimeMs(withQueryTime)).toBe(atHour(midnight(2026, 9, 10), 16))

    const kept = applyDueSchedule(
      dueApplyState({
        query: '',
        currentDueTimeMs: atHour(midnight(2026, 9, 4), 9),
        currentRecurrenceRrule: 'FREQ=DAILY',
      }),
      { type: 'calendar', dayStartMs: midnight(2026, 9, 10) },
    )
    expect(kept && formDueTimeMs(kept)).toBe(atHour(midnight(2026, 9, 10), 9))
    expect(kept?.recurrenceRrule).toBe('FREQ=DAILY')
  })

  it('clear removes due and Recurrence', () => {
    const applied = applyDueSchedule(
      dueApplyState({ currentDueTimeMs: midnight(2026, 9, 4), currentRecurrenceRrule: 'FREQ=DAILY' }),
      { type: 'clear' },
    )
    expect(applied?.hasDueDate).toBe(false)
    expect(applied?.recurrenceRrule).toBeNull()
  })

  it('ms round-trips title-token due through the same form values', () => {
    const timedMs = atHour(midnight(2026, 9, 5), 16, 30)
    const applied = applyDueSchedule(dueApplyState(), {
      type: 'ms',
      dueTimeMs: timedMs,
      recurrenceRrule: 'FREQ=WEEKLY',
    })
    expect(applied?.hasDueDate).toBe(true)
    expect(applied?.recurrenceRrule).toBe('FREQ=WEEKLY')
    expect(applied && formDueTimeMs(applied)).toBe(timedMs)

    const cleared = applyDueSchedule(dueApplyState(), { type: 'ms', dueTimeMs: null, recurrenceRrule: 'FREQ=DAILY' })
    expect(cleared?.hasDueDate).toBe(false)
    expect(cleared?.recurrenceRrule).toBeNull()
  })
})

describe('applyComposerDuePatch', () => {
  it('maps a due/recurrence ms patch onto form values and save due', () => {
    const timedMs = atHour(midnight(2026, 9, 5), 16, 30)
    const applied = applyComposerDuePatch(
      { clock: CLOCK, currentDueTimeMs: null, currentRecurrenceRrule: null },
      { dueTimeMs: timedMs, recurrenceRrule: 'FREQ=WEEKLY' },
    )
    expect(applied.save).toBe('due')
    expect(applied.due.hasDueDate).toBe(true)
    expect(applied.due.recurrenceRrule).toBe('FREQ=WEEKLY')
    expect(formDueTimeMs(applied.due)).toBe(timedMs)
  })

  it('clears due form values when the patch has no due time', () => {
    const applied = applyComposerDuePatch(
      { clock: CLOCK, currentDueTimeMs: midnight(2026, 9, 4), currentRecurrenceRrule: 'FREQ=DAILY' },
      { dueTimeMs: null, recurrenceRrule: 'FREQ=DAILY' },
    )
    expect(applied.save).toBe('due')
    expect(applied.due.hasDueDate).toBe(false)
    expect(applied.due.recurrenceRrule).toBeNull()
  })
})

describe('composerDueChip', () => {
  it('labels a timed due with recurrence from form field values', () => {
    const timedMs = atHour(midnight(2026, 9, 4), 16, 30)
    const dueDate = new Date(timedMs)
    const dueTime = new Date(2000, 0, 1, 16, 30, 0, 0)
    const chip = composerDueChip({
      hasDueDate: true,
      dueDate,
      dueTime,
      recurrenceRrule: 'FREQ=DAILY',
      clock: CLOCK,
    })
    expect(chip.dueTimeMs).toBe(timedMs)
    expect(chip.recurrenceRrule).toBe('FREQ=DAILY')
    expect(chip.label).toBe(
      formatDueScheduleCurrent({ dueTimeMs: timedMs, recurrenceRrule: 'FREQ=DAILY', clock: CLOCK }),
    )
  })

  it('labels no date when hasDueDate is false', () => {
    const chip = composerDueChip({
      hasDueDate: false,
      dueDate: new Date(midnight(2026, 9, 4)),
      dueTime: new Date(2000, 0, 1, 0, 0, 0, 0),
      recurrenceRrule: 'FREQ=DAILY',
      clock: CLOCK,
    })
    expect(chip.dueTimeMs).toBeNull()
    expect(chip.recurrenceRrule).toBe('FREQ=DAILY')
    expect(chip.label).toBe('No date')
  })
})
