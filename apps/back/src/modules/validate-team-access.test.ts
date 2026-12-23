import { describe, expect, it } from 'vitest'
import { validateConvexTeamAccess } from './convex'

describe('validateConvexTeamAccess', () => {
  it('returns true when user is in memberIds', () => {
    expect(validateConvexTeamAccess({ isActive: true, ownerIds: ['a'], memberIds: ['b', 'user_1'] }, ['user_1'])).toBe(
      true,
    )
  })

  it('returns true when user is in ownerIds', () => {
    expect(validateConvexTeamAccess({ isActive: true, ownerIds: ['user_1'], memberIds: ['b'] }, ['user_1'])).toBe(true)
  })

  it('returns false when user is not in any ids', () => {
    expect(validateConvexTeamAccess({ isActive: true, ownerIds: ['a'], memberIds: ['b'] }, ['user_1'])).toBe(false)
  })

  it('returns false when team is inactive even if user is a member', () => {
    expect(validateConvexTeamAccess({ isActive: false, ownerIds: ['user_1'], memberIds: ['user_1'] }, ['user_1'])).toBe(
      false,
    )
  })

  it('matches against any of the provided userIds (fallback support)', () => {
    expect(
      validateConvexTeamAccess({ isActive: true, ownerIds: ['a'], memberIds: ['legacy_id'] }, [
        'convex_id',
        'legacy_id',
      ]),
    ).toBe(true)
  })

  it('returns false for empty userIds', () => {
    expect(validateConvexTeamAccess({ isActive: true, ownerIds: ['a'], memberIds: ['b'] }, [])).toBe(false)
  })
})
