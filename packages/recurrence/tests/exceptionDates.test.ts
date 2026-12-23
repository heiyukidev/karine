import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { addException, filterExceptions, hasException, normalizeExceptions, removeException } from '../index'

describe('leftover Exception Dates (internal)', () => {
  const tz = 'UTC'
  const morning = Date.UTC(2025, 2, 10, 8, 30, 0)
  const evening = Date.UTC(2025, 2, 10, 20, 0, 0)
  const dayStamp = DateTime.fromMillis(morning, { zone: tz }).startOf('day').toMillis()

  it('normalizeExceptions aligns to day boundaries', () => {
    const norm = normalizeExceptions([morning, evening], tz)
    expect(norm).toEqual([dayStamp])
  })

  it('hasException matches same calendar day', () => {
    expect(hasException([dayStamp], evening, tz)).toBe(true)
    expect(hasException([dayStamp], Date.UTC(2025, 2, 11, 1, 0, 0), tz)).toBe(false)
  })

  it('addException dedupes normalized days', () => {
    expect(addException([], morning, tz)).toEqual([dayStamp])
    expect(addException([dayStamp], evening, tz)).toEqual([dayStamp])
  })

  it('removeException drops matching day', () => {
    expect(removeException([dayStamp], morning, tz)).toEqual([])
  })

  it('filterExceptions removes exception days', () => {
    const occs = [morning, Date.UTC(2025, 2, 11, 12, 0, 0)]
    expect(filterExceptions(occs, [dayStamp], tz)).toEqual([Date.UTC(2025, 2, 11, 12, 0, 0)])
  })

  it('filterExceptions removes exact exceptionOccurrences', () => {
    const occs = [100, 200, 300]
    expect(filterExceptions(occs, [], tz, [200])).toEqual([100, 300])
  })
})
