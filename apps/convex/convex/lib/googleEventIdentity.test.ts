import { describe, expect, it } from 'vitest'
import { assign, every, filter, find, findIndex, get, map, mapValues } from 'lodash'
import { findByGoogleEventInner, matchesCalendarIdentity, type FindByGoogleEventInnerArgs } from './googleEventIdentity'

const createMockCtx = (initialTasks: any[], extraTables: Record<string, any[]> = {}) => {
  const tables: Record<string, any[]> = assign(
    {
      tasks: map(initialTasks, (t) => ({ ...t })),
      googleCalendarEventLinks: [],
    },
    mapValues(extraTables, (rows) => map(rows, (r) => ({ ...r }))),
  )
  const rowsFor = (table: string) => tables[table] ?? []

  const matchIndex = (table: string, indexFn: (q: any) => any) => {
    const constraints: [string, any][] = []
    const q: any = {
      eq: (field: string, value: any) => {
        constraints.push([field, value])
        return q
      },
    }
    indexFn(q)
    return filter(rowsFor(table), (item) => every(constraints, ([field, value]) => get(item, field) === value))
  }

  return {
    db: {
      query: (table: string) => ({
        withIndex: (_name: string, indexFn: any) => ({
          collect: async () => matchIndex(table, indexFn),
          unique: async () => matchIndex(table, indexFn)[0] ?? null,
        }),
        collect: async () => [...rowsFor(table)],
      }),
      get: async (id: any) => find(rowsFor('tasks'), (t) => t._id === id) ?? null,
      patch: async (id: any, patch: Record<string, unknown>) => {
        const idx = findIndex(rowsFor('tasks'), (t) => t._id === id)
        if (idx >= 0) tables.tasks[idx] = { ...tables.tasks[idx], ...patch }
      },
      insert: async (table: string, doc: any) => {
        const id = `gen_${Math.random().toString(36).slice(2)}`
        rowsFor(table).push({ ...doc, _id: id })
        return id
      },
    },
    _tasks: tables.tasks,
  }
}

const findArgs = (overrides: Partial<FindByGoogleEventInnerArgs> = {}): FindByGoogleEventInnerArgs => ({
  ownerId: 'user_1',
  eventId: 'evt_unrelated',
  ...overrides,
})

describe('matchesCalendarIdentity', () => {
  it('prefers googleCalendarId when both the arg and the Task field are present', () => {
    const task = {
      googleEvent: {
        eventId: 'evt_1',
        calendarId: 'shared@group.calendar.google.com',
        googleCalendarId: 'gcal_account_a',
      },
    }

    expect(matchesCalendarIdentity(task, 'shared@group.calendar.google.com', 'gcal_account_a')).toBe(true)
    expect(matchesCalendarIdentity(task, 'shared@group.calendar.google.com', 'gcal_account_b')).toBe(false)
  })

  it('falls back to calendarId when the Task has no googleCalendarId', () => {
    const task = { googleEvent: { eventId: 'evt_1', calendarId: 'cal_1' } }

    expect(matchesCalendarIdentity(task, 'cal_1', 'gcal_123')).toBe(true)
    expect(matchesCalendarIdentity(task, 'cal_other', 'gcal_123')).toBe(false)
  })

  it('matches calendarId when googleCalendarId is omitted', () => {
    const task = {
      googleEvent: {
        eventId: 'evt_1',
        calendarId: 'cal_1',
        googleCalendarId: 'gcal_a',
      },
    }

    expect(matchesCalendarIdentity(task, 'cal_1')).toBe(true)
    expect(matchesCalendarIdentity(task, 'cal_other')).toBe(false)
  })
})

describe('findByGoogleEventInner', () => {
  const instanceStart = 1_700_000_000_000
  const eventStart = 1_700_000_360_000

  it('returns googleCanonical when seriesId + instanceStartTimeUnix match the owner', async () => {
    const ctx = createMockCtx([
      {
        _id: 'canonical_hit',
        ownerId: 'user_1',
        status: 'active',
        googleEvent: {
          eventId: 'occ_1',
          seriesId: 'series_1',
          instanceStartTimeUnix: instanceStart,
        },
      },
      {
        _id: 'other_owner',
        ownerId: 'user_other',
        status: 'active',
        googleEvent: {
          eventId: 'occ_other',
          seriesId: 'series_1',
          instanceStartTimeUnix: instanceStart,
        },
      },
    ])

    const result = await findByGoogleEventInner(
      ctx as any,
      findArgs({
        seriesId: 'series_1',
        instanceStartTimeUnix: instanceStart,
      }),
    )

    expect(result?.strategy).toBe('googleCanonical')
    expect(result?.task._id).toBe('canonical_hit')
  })

  it('matches nested googleEvent when googleCalendarEventLinks has no rows', async () => {
    const ctx = createMockCtx(
      [
        {
          _id: 'nested_only',
          ownerId: 'user_1',
          status: 'active',
          googleEvent: { eventId: 'evt_nested' },
        },
      ],
      { googleCalendarEventLinks: [] },
    )

    const result = await findByGoogleEventInner(ctx as any, findArgs({ eventId: 'evt_nested' }))

    expect(result?.strategy).toBe('exactEventId')
    expect(result?.task._id).toBe('nested_only')
  })

  it('returns exactEventId when a unique Task eventId matches', async () => {
    const ctx = createMockCtx([
      {
        _id: 'exact_unique',
        ownerId: 'user_1',
        status: 'active',
        googleEvent: { eventId: 'evt_exact' },
      },
    ])

    const result = await findByGoogleEventInner(ctx as any, findArgs({ eventId: 'evt_exact' }))

    expect(result?.strategy).toBe('exactEventId')
    expect(result?.task._id).toBe('exact_unique')
  })

  it('disambiguates multiple exactEventId matches toward the original Task', async () => {
    const ctx = createMockCtx([
      {
        _id: 'clone',
        ownerId: 'user_1',
        status: 'active',
        googleEvent: { eventId: 'evt_dup', isTheOriginalTask: false },
      },
      {
        _id: 'original',
        ownerId: 'user_1',
        status: 'active',
        googleEvent: { eventId: 'evt_dup', isTheOriginalTask: true },
      },
    ])

    const result = await findByGoogleEventInner(ctx as any, findArgs({ eventId: 'evt_dup' }))

    expect(result?.strategy).toBe('exactEventId')
    expect(result?.task._id).toBe('original')
  })

  it('returns googleSeriesIdDisambiguated picking the closest dueTime to eventStartTimeUnix', async () => {
    const ctx = createMockCtx([
      {
        _id: 'far',
        ownerId: 'user_1',
        status: 'active',
        dueTime: eventStart + 86_400_000,
        googleEvent: { eventId: 'occ_far', seriesId: 'series_1' },
      },
      {
        _id: 'close',
        ownerId: 'user_1',
        status: 'active',
        dueTime: eventStart + 60_000,
        googleEvent: { eventId: 'occ_close', seriesId: 'series_1' },
      },
    ])

    const result = await findByGoogleEventInner(
      ctx as any,
      findArgs({
        seriesId: 'series_1',
        eventStartTimeUnix: eventStart,
      }),
    )

    expect(result?.strategy).toBe('googleSeriesIdDisambiguated')
    expect(result?.task._id).toBe('close')
  })

  it('uses getOriginalEventId on instance ids with _ for legacyHeuristic time proximity', async () => {
    const ctx = createMockCtx([
      {
        _id: 'series_head',
        ownerId: 'user_1',
        status: 'active',
        dueTime: eventStart + 30 * 60 * 1000,
        googleEvent: { eventId: 'abc123' },
      },
    ])

    const result = await findByGoogleEventInner(
      ctx as any,
      findArgs({
        eventId: 'abc123_20250912T190000Z',
        eventStartTimeUnix: eventStart,
      }),
    )

    expect(result?.strategy).toBe('legacyHeuristic')
    expect(result?.task._id).toBe('series_head')
  })

  it('uses legacyHeuristic date proximity when time is outside the 1h window', async () => {
    const sameDayFar = eventStart + 5 * 60 * 60 * 1000
    const ctx = createMockCtx([
      {
        _id: 'same_day',
        ownerId: 'user_1',
        status: 'active',
        dueTime: sameDayFar,
        googleEvent: { eventId: 'abc123' },
      },
    ])

    const result = await findByGoogleEventInner(
      ctx as any,
      findArgs({
        eventId: 'abc123_20250912T190000Z',
        eventStartTimeUnix: eventStart,
      }),
    )

    expect(result?.strategy).toBe('legacyHeuristic')
    expect(result?.task._id).toBe('same_day')
  })

  it('matches via fallbackOwnerId when the primary owner has no Task', async () => {
    const ctx = createMockCtx([
      {
        _id: 'legacy_owned',
        ownerId: 'mongo_1',
        status: 'active',
        googleEvent: {
          eventId: 'occ_1',
          seriesId: 'series_1',
          instanceStartTimeUnix: instanceStart,
        },
      },
    ])

    const result = await findByGoogleEventInner(
      ctx as any,
      findArgs({
        ownerId: 'convex_1',
        fallbackOwnerId: 'mongo_1',
        seriesId: 'series_1',
        instanceStartTimeUnix: instanceStart,
      }),
    )

    expect(result?.strategy).toBe('googleCanonical')
    expect(result?.task._id).toBe('legacy_owned')
  })

  it('returns null on owner mismatch without fallbackOwnerId', async () => {
    const ctx = createMockCtx([
      {
        _id: 'someone_else',
        ownerId: 'user_other',
        status: 'active',
        googleEvent: {
          eventId: 'occ_1',
          seriesId: 'series_1',
          instanceStartTimeUnix: instanceStart,
        },
      },
    ])

    const result = await findByGoogleEventInner(
      ctx as any,
      findArgs({
        seriesId: 'series_1',
        instanceStartTimeUnix: instanceStart,
      }),
    )

    expect(result).toBeNull()
  })

  it('returns null when no strategy matches', async () => {
    const ctx = createMockCtx([
      {
        _id: 'unrelated',
        ownerId: 'user_1',
        status: 'active',
        googleEvent: { eventId: 'other_evt' },
      },
    ])

    const result = await findByGoogleEventInner(ctx as any, findArgs({ eventId: 'missing_evt' }))

    expect(result).toBeNull()
  })

  it('returns canonicalLegacy when recurringEventId + originalStartTimeUnix match', async () => {
    const ctx = createMockCtx([
      {
        _id: 'legacy_canonical',
        ownerId: 'user_1',
        status: 'active',
        googleEvent: {
          eventId: 'occ_legacy',
          recurringEventId: 'rec_1',
          originalStartTimeUnix: instanceStart,
        },
      },
    ])

    const result = await findByGoogleEventInner(
      ctx as any,
      findArgs({
        recurringEventId: 'rec_1',
        originalStartTimeUnix: instanceStart,
      }),
    )

    expect(result?.strategy).toBe('canonicalLegacy')
    expect(result?.task._id).toBe('legacy_canonical')
  })

  it('returns googleSourceEventId for a unique sourceEventId match', async () => {
    const ctx = createMockCtx([
      {
        _id: 'source_hit',
        ownerId: 'user_1',
        status: 'active',
        googleEvent: { eventId: 'occ_src', sourceEventId: 'src_1' },
      },
    ])

    const result = await findByGoogleEventInner(ctx as any, findArgs({ sourceEventId: 'src_1' }))

    expect(result?.strategy).toBe('googleSourceEventId')
    expect(result?.task._id).toBe('source_hit')
  })

  it('returns googleSeriesId when a unique active Series Task matches', async () => {
    const ctx = createMockCtx([
      {
        _id: 'series_unique',
        ownerId: 'user_1',
        status: 'active',
        googleEvent: { eventId: 'occ_series', seriesId: 'series_1' },
      },
    ])

    const result = await findByGoogleEventInner(ctx as any, findArgs({ seriesId: 'series_1' }))

    expect(result?.strategy).toBe('googleSeriesId')
    expect(result?.task._id).toBe('series_unique')
  })

  it('returns googleSeriesIdStable picking latest dueTime when eventStartTimeUnix is absent', async () => {
    const ctx = createMockCtx([
      {
        _id: 'older',
        ownerId: 'user_1',
        status: 'active',
        dueTime: eventStart,
        googleEvent: { eventId: 'occ_old', seriesId: 'series_1' },
      },
      {
        _id: 'newer',
        ownerId: 'user_1',
        status: 'active',
        dueTime: eventStart + 86_400_000,
        googleEvent: { eventId: 'occ_new', seriesId: 'series_1' },
      },
    ])

    const result = await findByGoogleEventInner(ctx as any, findArgs({ seriesId: 'series_1' }))

    expect(result?.strategy).toBe('googleSeriesIdStable')
    expect(result?.task._id).toBe('newer')
  })

  it('returns recurringSeriesIdDisambiguated picking closest dueTime', async () => {
    const ctx = createMockCtx([
      {
        _id: 'rec_far',
        ownerId: 'user_1',
        status: 'active',
        dueTime: eventStart + 86_400_000,
        googleEvent: { eventId: 'rec_1' },
      },
      {
        _id: 'rec_close',
        ownerId: 'user_1',
        status: 'completed',
        dueTime: eventStart + 1_000,
        googleEvent: { eventId: 'occ_x', recurringEventId: 'rec_1' },
      },
    ])

    const result = await findByGoogleEventInner(
      ctx as any,
      findArgs({
        recurringEventId: 'rec_1',
        eventStartTimeUnix: eventStart,
      }),
    )

    expect(result?.strategy).toBe('recurringSeriesIdDisambiguated')
    expect(result?.task._id).toBe('rec_close')
  })
})
