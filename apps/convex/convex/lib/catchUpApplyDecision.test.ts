import { describe, expect, it } from 'vitest'
import { assertValidCatchUpTimezone } from './catchUp'

describe('assertValidCatchUpTimezone', () => {
  it('accepts IANA zones', () => {
    expect(assertValidCatchUpTimezone('Europe/Paris')).toBe('Europe/Paris')
  })

  it('trims whitespace', () => {
    expect(assertValidCatchUpTimezone('  UTC  ')).toBe('UTC')
  })

  it('rejects empty', () => {
    expect(() => assertValidCatchUpTimezone('')).toThrow('timezone is required')
    expect(() => assertValidCatchUpTimezone('   ')).toThrow('timezone is required')
    expect(() => assertValidCatchUpTimezone(undefined)).toThrow('timezone is required')
  })

  it('rejects invalid zone strings', () => {
    expect(() => assertValidCatchUpTimezone('Not/AZone')).toThrow('invalid timezone')
  })
})
