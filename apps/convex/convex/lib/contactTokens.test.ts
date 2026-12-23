import { describe, expect, it } from 'vitest'
import { buildContactInviteAcceptUrl, formatInviterDisplayName, normalizeContactEmail } from './contactTokens'

describe('normalizeContactEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeContactEmail('  Alice@Example.COM ')).toBe('alice@example.com')
  })
})

describe('formatInviterDisplayName', () => {
  it('uses first and last name when either is non-empty', () => {
    expect(
      formatInviterDisplayName({
        firstName: 'Ada',
        lastName: '',
        email: 'ada@example.com',
      }),
    ).toBe('Ada')
  })

  it('falls back to email when name is empty', () => {
    expect(
      formatInviterDisplayName({
        firstName: '',
        lastName: '',
        email: 'ada@example.com',
      }),
    ).toBe('ada@example.com')
  })
})

describe('buildContactInviteAcceptUrl', () => {
  it('builds accept URL from SITE_URL', () => {
    const prev = process.env.SITE_URL
    process.env.SITE_URL = 'https://app.karine.invalid'
    expect(buildContactInviteAcceptUrl('abc123')).toBe('https://app.karine.invalid/settings/contacts/accept?token=abc123')
    process.env.SITE_URL = prev
  })
})
