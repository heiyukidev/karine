import { describe, expect, it } from 'vitest'
import {
  buildVirtualOccurrenceId,
  parseOccurrenceIdentity,
  sameOccurrenceIdentity,
  sameSeriesRoot,
  toConvexOccurrenceMutationArgs,
  toOccurrenceWriteArgs,
} from '../series'

describe('buildVirtualOccurrenceId', () => {
  it('encodes Series root plus slot as rootTaskId::timestamp', () => {
    expect(buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: 'rootTask', slot: 1_700_000_000_000 })).toBe(
      'rootTask::1700000000000',
    )
  })

  it('round-trips with parseOccurrenceIdentity', () => {
    const encoded = buildVirtualOccurrenceId({
      kind: 'virtual',
      seriesRootId: 'rootTask',
      slot: 1_700_000_000_000,
    })
    expect(encoded).toBe('rootTask::1700000000000')
    expect(parseOccurrenceIdentity(encoded)).toEqual({
      kind: 'virtual',
      seriesRootId: 'rootTask',
      slot: 1_700_000_000_000,
    })
  })
})

describe('parseOccurrenceIdentity', () => {
  it('parses id::timestamp as a Virtual occurrence identity', () => {
    expect(parseOccurrenceIdentity('id::1700000000000')).toEqual({
      kind: 'virtual',
      seriesRootId: 'id',
      slot: 1_700_000_000_000,
    })
  })

  it('treats a nonempty persisted Task id as persisted', () => {
    expect(parseOccurrenceIdentity('persistedOcc123')).toEqual({
      kind: 'persisted',
      seriesRootId: 'persistedOcc123',
    })
  })

  it('returns undefined for empty raw and undefined', () => {
    expect(parseOccurrenceIdentity('')).toBeUndefined()
    expect(parseOccurrenceIdentity(undefined)).toBeUndefined()
  })

  it('treats a missing separator as persisted, not virtual', () => {
    expect(parseOccurrenceIdentity('id')).toEqual({
      kind: 'persisted',
      seriesRootId: 'id',
    })
  })

  it('treats a trailing separator as persisted, not virtual', () => {
    expect(parseOccurrenceIdentity('id::')).toEqual({
      kind: 'persisted',
      seriesRootId: 'id::',
    })
  })

  it('treats a non-finite suffix as persisted, not virtual', () => {
    expect(parseOccurrenceIdentity('rootTask::not-a-number')).toEqual({
      kind: 'persisted',
      seriesRootId: 'rootTask::not-a-number',
    })
    expect(parseOccurrenceIdentity('rootTask::Infinity')).toEqual({
      kind: 'persisted',
      seriesRootId: 'rootTask::Infinity',
    })
  })

  it('treats a leading separator as persisted, not virtual', () => {
    expect(parseOccurrenceIdentity('::123')).toEqual({
      kind: 'persisted',
      seriesRootId: '::123',
    })
  })

  it('treats junk::not-a-number as persisted, not virtual', () => {
    expect(parseOccurrenceIdentity('junk::not-a-number')).toEqual({
      kind: 'persisted',
      seriesRootId: 'junk::not-a-number',
    })
  })

  it('round-trips Virtual occurrence ids via build and parseOccurrenceIdentity', () => {
    const encoded = buildVirtualOccurrenceId({
      kind: 'virtual',
      seriesRootId: 'rootTask',
      slot: 1_700_000_000_000,
    })
    expect(encoded).toBe('rootTask::1700000000000')
    expect(parseOccurrenceIdentity(encoded)).toEqual({
      kind: 'virtual',
      seriesRootId: 'rootTask',
      slot: 1_700_000_000_000,
    })
  })
})

describe('toOccurrenceWriteArgs', () => {
  it('uses the parsed occurrence when no override is passed', () => {
    expect(toOccurrenceWriteArgs('rootTask::1700000000000')).toEqual({
      baseTaskId: 'rootTask',
      slot: 1_700_000_000_000,
    })
  })

  it('prefers an explicit slot override over the parsed suffix', () => {
    expect(toOccurrenceWriteArgs('rootTask::1700000000000', 1_800_000_000_000)).toEqual({
      baseTaskId: 'rootTask',
      slot: 1_800_000_000_000,
    })
  })

  it('returns undefined occurrence for a persisted id without override', () => {
    expect(toOccurrenceWriteArgs('rootTask')).toEqual({
      baseTaskId: 'rootTask',
      slot: undefined,
    })
  })
})

describe('toConvexOccurrenceMutationArgs', () => {
  it('maps a Virtual occurrence id to Convex mutation args', () => {
    expect(toConvexOccurrenceMutationArgs('rootTask::1700000000000')).toStrictEqual({
      taskId: 'rootTask',
      occurrenceDueTime: 1_700_000_000_000,
    })
  })

  it('keeps occurrenceDueTime present but undefined for a persisted id', () => {
    expect(toConvexOccurrenceMutationArgs('rootTask')).toStrictEqual({
      taskId: 'rootTask',
      occurrenceDueTime: undefined,
    })
  })

  it('threads extra fields through unchanged', () => {
    expect(toConvexOccurrenceMutationArgs('rootTask::1700000000000', { archiveAllNext: true })).toStrictEqual({
      taskId: 'rootTask',
      occurrenceDueTime: 1_700_000_000_000,
      archiveAllNext: true,
    })
  })

  it('prefers an explicit occurrenceDueTime in extra over the parsed slot', () => {
    expect(
      toConvexOccurrenceMutationArgs('rootTask::1700000000000', { occurrenceDueTime: 1_800_000_000_000 }),
    ).toStrictEqual({
      taskId: 'rootTask',
      occurrenceDueTime: 1_800_000_000_000,
    })
  })

  it('falls back to the parsed slot when extra occurrenceDueTime is undefined', () => {
    expect(
      toConvexOccurrenceMutationArgs('rootTask::1700000000000', {
        deleteAllNext: undefined,
        occurrenceDueTime: undefined,
      }),
    ).toStrictEqual({
      taskId: 'rootTask',
      occurrenceDueTime: 1_700_000_000_000,
      deleteAllNext: undefined,
    })
  })
})

describe('sameOccurrenceIdentity', () => {
  it('treats padded and trimmed virtual ids as the same occurrence', () => {
    expect(sameOccurrenceIdentity('  rootTask::1700000000000  ', 'rootTask::1700000000000')).toBe(true)
  })

  it('does not treat different slots as the same occurrence', () => {
    expect(sameOccurrenceIdentity('rootTask::1700000000000', 'rootTask::1800000000000')).toBe(false)
  })
})

describe('sameSeriesRoot', () => {
  it('treats different slots on the same Series root as the same series', () => {
    expect(sameSeriesRoot('rootTask::1700000000000', 'rootTask::1800000000000')).toBe(true)
  })

  it('treats a persisted root and a virtual slot as the same series', () => {
    expect(sameSeriesRoot('rootTask', 'rootTask::1700000000000')).toBe(true)
  })

  it('does not treat two empty ids as the same series', () => {
    expect(sameSeriesRoot('', '')).toBe(false)
  })

  it('does not treat an empty id and a Series root as the same series', () => {
    expect(sameSeriesRoot('', 'rootTask')).toBe(false)
  })

  it('does not treat whitespace-only ids as the same series', () => {
    expect(sameSeriesRoot('   ', '   ')).toBe(false)
  })
})
