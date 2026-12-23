import { describe, expect, it } from 'vitest'
import { reviewCardsLeft } from '../review'

const cards = (overdue: string[], dueToday: string[]) => ({
  overdue: overdue.map((_id) => ({ _id })),
  dueToday: dueToday.map((_id) => ({ _id })),
})

describe('Review tab count', () => {
  it('drops a decided card before the server catches up', () => {
    expect(reviewCardsLeft(cards(['late'], ['today']), ['late'])).toBe(1)
  })

  it('does not count a decided card twice once the server drops it', () => {
    expect(reviewCardsLeft(cards([], ['today']), ['late'])).toBe(1)
  })

  it('reads zero when every card is decided', () => {
    expect(reviewCardsLeft(cards([], ['today']), ['late', 'today'])).toBe(0)
  })
})
