import { describe, expect, it } from 'vitest'
import { holdQueryAnswer } from '@/logic/heldAnswer'

describe('holdQueryAnswer', () => {
  it('keeps the last answer while the same key re-subscribes on a clock tick', () => {
    const held = holdQueryAnswer(undefined, 'org_1', ['Milk'])
    expect(holdQueryAnswer(held, 'org_1', undefined)?.value).toEqual(['Milk'])
  })

  it('drops an answer that belongs to another key until that key answers', () => {
    const held = holdQueryAnswer(undefined, 'org_1', ['Milk'])
    expect(holdQueryAnswer(held, 'org_2', undefined)).toBeUndefined()
    expect(holdQueryAnswer(held, 'org_2', ['Bread'])?.value).toEqual(['Bread'])
  })
})
