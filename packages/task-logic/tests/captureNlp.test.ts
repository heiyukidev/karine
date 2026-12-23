import { Priority } from '@karine/types'
import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { parseCaptureTitle } from '../capture'

const UNTITLED = 'Untitled'

const TIMEZONE = 'Europe/Paris'
const NOW = DateTime.fromObject(
  { year: 2026, month: 8, day: 5, hour: 12, minute: 0, second: 0 },
  { zone: TIMEZONE },
).toJSDate()

const TAG_CATALOG = [
  { _id: 'work-id', title: 'Work', teamId: 'team-house' },
  { id: 'personal-id', title: 'Personal', teamId: 'team-inbox' },
]

const BASE = 'Buy milk'
const NUMERIC_DUE = '2026-08-15'

function midnight(year: number, month: number, day: number): number {
  return DateTime.fromObject({ year, month, day }, { zone: TIMEZONE }).startOf('day').toMillis()
}

function parseOptions() {
  return { now: NOW, timezone: TIMEZONE }
}

function expectedDueForPhrase(phrase: string): number | undefined {
  switch (phrase) {
    case 'today':
      return midnight(2026, 8, 5)
    case 'tomorrow':
      return midnight(2026, 8, 6)
    case 'next week':
      return midnight(2026, 8, 12)
    case 'next Monday':
      return midnight(2026, 8, 10)
    case 'Monday':
      return midnight(2026, 8, 10)
    case NUMERIC_DUE:
      return midnight(2026, 8, 15)
    default:
      return undefined
  }
}

type PriorityAxis = 'none' | '!high' | '!medium' | '!low'
type TagsAxis = 'none' | 'one' | 'two'
type DateAxis = 'none' | 'today' | 'tomorrow' | 'next week' | 'next Monday' | 'Monday' | typeof NUMERIC_DUE

function priorityToken(axis: PriorityAxis): string {
  return axis === 'none' ? '' : axis
}

function tagsToken(axis: TagsAxis): string {
  if (axis === 'none') return ''
  if (axis === 'one') return '#Work'
  return '#Work #Personal'
}

function dateToken(axis: DateAxis): string {
  return axis === 'none' ? '' : axis
}

function buildMatrixTitle(priority: PriorityAxis, tags: TagsAxis, date: DateAxis): string {
  return [BASE, priorityToken(priority), dateToken(date), tagsToken(tags)].filter(Boolean).join(' ')
}

function expectedPriority(
  axis: PriorityAxis,
): typeof Priority.High | typeof Priority.Medium | typeof Priority.Low | undefined {
  switch (axis) {
    case '!high':
      return Priority.High
    case '!medium':
      return Priority.Medium
    case '!low':
      return Priority.Low
    default:
      return undefined
  }
}

function expectedTagIds(axis: TagsAxis): string[] {
  if (axis === 'none') return []
  if (axis === 'one') return ['work-id']
  return ['work-id', 'personal-id']
}

const PRIORITY_AXES: PriorityAxis[] = ['none', '!high', '!medium', '!low']
const TAGS_AXES: TagsAxis[] = ['none', 'one', 'two']
const DATE_AXES: DateAxis[] = ['none', 'today', 'tomorrow', 'next week', 'next Monday', 'Monday', NUMERIC_DUE]

const MATRIX_CASES = PRIORITY_AXES.flatMap((priority) =>
  TAGS_AXES.flatMap((tags) =>
    DATE_AXES.map((date) => ({
      name: `priority=${priority}; tags=${tags}; date=${date}`,
      priority,
      tags,
      date,
    })),
  ),
)

describe('parseCaptureTitle combinatorial matrix', () => {
  expect(MATRIX_CASES).toHaveLength(84)

  it.each(MATRIX_CASES)('$name', ({ priority, tags, date }) => {
    const title = buildMatrixTitle(priority, tags, date)
    const result = parseCaptureTitle(title, TAG_CATALOG, parseOptions())

    expect(result.cleanedTitle).toBe(BASE)
    expect(result.priority).toBe(expectedPriority(priority))
    expect(result.dueTimeMs).toBe(expectedDueForPhrase(dateToken(date) || 'none'))
    expect(result.tagIds).toEqual(expectedTagIds(tags))
    expect(result.hasStructuredFields).toBe(priority !== 'none' || tags !== 'none' || date !== 'none')
  })
})

describe('parseCaptureTitle recurrence phrases', () => {
  it.each([
    ['every day', 'FREQ=DAILY'],
    ['daily', 'FREQ=DAILY'],
    ['every week', 'FREQ=WEEKLY'],
    ['weekly', 'FREQ=WEEKLY'],
    ['every Monday', 'FREQ=WEEKLY;BYDAY=MO'],
    ['every month', 'FREQ=MONTHLY'],
    ['monthly', 'FREQ=MONTHLY'],
  ] as const)('parses %s as %s', (phrase, rrule) => {
    const result = parseCaptureTitle(`${BASE} ${phrase}`, TAG_CATALOG, parseOptions())
    expect(result.recurrenceRrule).toBe(rrule)
    expect(result.cleanedTitle).toBe(BASE)
  })
})

describe('parseCaptureTitle additional behavior', () => {
  it('sets due today when recurrence has no due phrase', () => {
    const result = parseCaptureTitle('every day', TAG_CATALOG, parseOptions())
    expect(result.recurrenceRrule).toBe('FREQ=DAILY')
    expect(result.dueTimeMs).toBe(midnight(2026, 8, 5))
    expect(result.cleanedTitle).toBe(UNTITLED)
  })

  it('prefers every Monday over bare Monday', () => {
    const result = parseCaptureTitle('every Monday standup', TAG_CATALOG, parseOptions())
    expect(result.recurrenceRrule).toBe('FREQ=WEEKLY;BYDAY=MO')
    expect(result.dueTimeMs).toBe(midnight(2026, 8, 5))
    expect(result.cleanedTitle).toBe('standup')
  })

  it('keeps unknown # tokens in cleaned title', () => {
    const result = parseCaptureTitle('Buy milk #Unknown #Work', TAG_CATALOG, parseOptions())
    expect(result.cleanedTitle).toBe('Buy milk #Unknown')
    expect(result.tagIds).toEqual(['work-id'])
    expect(result.titleForCreate).toBe('Buy milk #Unknown #Work')
  })

  it('resolves Convex _id catalog rows without a pre-reshaped id', () => {
    const result = parseCaptureTitle('Buy milk #Work', [{ _id: 'work-id', title: 'Work' }], parseOptions())
    expect(result.tagIds).toEqual(['work-id'])
    expect(result.cleanedTitle).toBe(BASE)
  })

  it('prefixes Untitled for tag-only create titles sent to the server', () => {
    const result = parseCaptureTitle('#Work', TAG_CATALOG, parseOptions())
    expect(result.cleanedTitle).toBe(UNTITLED)
    expect(result.tagIds).toEqual(['work-id'])
    expect(result.titleForCreate).toBe('Untitled #Work')
  })

  it('returns Untitled when stripped title is empty', () => {
    const result = parseCaptureTitle('!high today', TAG_CATALOG, parseOptions())
    expect(result.cleanedTitle).toBe(UNTITLED)
    expect(result.priority).toBe(Priority.High)
    expect(result.dueTimeMs).toBe(midnight(2026, 8, 5))
  })

  it('parses case-insensitive priority bangs', () => {
    const result = parseCaptureTitle('Buy milk !HIGH', TAG_CATALOG, parseOptions())
    expect(result.priority).toBe(Priority.High)
    expect(result.cleanedTitle).toBe(BASE)
  })

  it('keeps unrecognized tokens in title', () => {
    const result = parseCaptureTitle('Buy milk someday !neutral', TAG_CATALOG, parseOptions())
    expect(result.cleanedTitle).toBe('Buy milk someday !neutral')
    expect(result.priority).toBeUndefined()
  })

  it('uses bare Monday as today when now is Monday', () => {
    const mondayNow = DateTime.fromObject({ year: 2026, month: 8, day: 10, hour: 9 }, { zone: TIMEZONE }).toJSDate()
    const result = parseCaptureTitle('Buy milk Monday', TAG_CATALOG, {
      now: mondayNow,
      timezone: TIMEZONE,
    })
    expect(result.dueTimeMs).toBe(midnight(2026, 8, 10))
    expect(result.cleanedTitle).toBe(BASE)
  })

  it('parses dd-MM-yyyy numeric due', () => {
    const result = parseCaptureTitle('Buy milk 15-08-2026', TAG_CATALOG, parseOptions())
    expect(result.dueTimeMs).toBe(midnight(2026, 8, 15))
    expect(result.cleanedTitle).toBe(BASE)
  })

  it('keeps losing due tokens in cleaned title (left-to-right first wins)', () => {
    const result = parseCaptureTitle('Buy milk tomorrow today', TAG_CATALOG, parseOptions())
    expect(result.dueTimeMs).toBe(midnight(2026, 8, 6))
    expect(result.cleanedTitle).toBe('Buy milk today')
  })

  it('uses next Monday as +7 days when today is Monday (bare Monday stays today)', () => {
    const mondayNow = DateTime.fromObject({ year: 2026, month: 8, day: 10, hour: 9 }, { zone: TIMEZONE }).toJSDate()
    const nextMonday = parseCaptureTitle('next Monday', TAG_CATALOG, {
      now: mondayNow,
      timezone: TIMEZONE,
    })
    const bareMonday = parseCaptureTitle('Monday', TAG_CATALOG, {
      now: mondayNow,
      timezone: TIMEZONE,
    })
    expect(nextMonday.dueTimeMs).toBe(midnight(2026, 8, 17))
    expect(bareMonday.dueTimeMs).toBe(midnight(2026, 8, 10))
  })
})

describe('parseCaptureTitle titleForCreate', () => {
  it.each([
    ['Buy milk #Work', 'Buy milk #Work', 'Buy milk'],
    ['#Work', 'Untitled #Work', UNTITLED],
    ['!high today', UNTITLED, UNTITLED],
    ['every day', UNTITLED, UNTITLED],
  ] as const)('titleForCreate for %j', (input, titleForCreate, cleanedTitle) => {
    const result = parseCaptureTitle(input, TAG_CATALOG, parseOptions())
    expect(result.titleForCreate).toBe(titleForCreate)
    expect(result.cleanedTitle).toBe(cleanedTitle)
  })
})

describe('parseCaptureTitle due + recurrence', () => {
  it.each([
    {
      name: 'tomorrow + every day',
      input: 'Buy milk tomorrow every day',
      dueTimeMs: midnight(2026, 8, 6),
      recurrenceRrule: 'FREQ=DAILY',
      cleanedTitle: BASE,
    },
    {
      name: 'every Monday + tomorrow',
      input: 'standup every Monday tomorrow',
      dueTimeMs: midnight(2026, 8, 6),
      recurrenceRrule: 'FREQ=WEEKLY;BYDAY=MO',
      cleanedTitle: 'standup',
    },
  ] as const)('$name', ({ input, dueTimeMs, recurrenceRrule, cleanedTitle }) => {
    const result = parseCaptureTitle(input, TAG_CATALOG, parseOptions())
    expect(result.dueTimeMs).toBe(dueTimeMs)
    expect(result.recurrenceRrule).toBe(recurrenceRrule)
    expect(result.cleanedTitle).toBe(cleanedTitle)
  })
})
