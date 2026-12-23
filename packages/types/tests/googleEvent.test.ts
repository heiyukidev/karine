import { describe, expect, it } from 'vitest'
import { getOriginalEventId } from '../google-event'

describe('getOriginalEventId', () => {
  it('returns the series master ID from an instance-style event ID', () => {
    expect(getOriginalEventId('abc123_20250912T190000Z')).toBe('abc123')
  })

  it('returns the full ID when there is no underscore', () => {
    expect(getOriginalEventId('abc123')).toBe('abc123')
  })

  it('preserves underscores that are part of the base ID', () => {
    expect(getOriginalEventId('abc_123_20250912T190000Z')).toBe('abc_123')
  })

  it('strips an all-day instance suffix (date only)', () => {
    expect(getOriginalEventId('abc123_20250912')).toBe('abc123')
  })

  it('returns empty string unchanged', () => {
    expect(getOriginalEventId('')).toBe('')
  })

  it('returns the full ID when the underscore suffix is not a timestamp', () => {
    expect(getOriginalEventId('abc_def')).toBe('abc_def')
  })

  it('returns the full ID for a base ID with underscores and no timestamp suffix', () => {
    expect(getOriginalEventId('my_event_id')).toBe('my_event_id')
  })
})
