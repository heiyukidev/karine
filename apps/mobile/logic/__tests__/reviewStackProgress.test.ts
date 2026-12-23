import { describe, expect, it } from 'vitest'
import { map } from 'lodash'
import {
  catchUpStackView,
  createCatchUpStackSession,
  type CatchUpStackSessionSnapshot,
} from '@karine/task-logic/catch-up-chrome'
import { occurrenceId } from '@karine/types/series'
import { snapshotAfterCatchUpRefusal } from '../catchUpRefusedSurface'

const cards = map(['a', 'b', 'c', 'd', 'e', 'f'], (id) => ({ _id: id }))

const progress = (
  tasks: { _id: string }[],
  session: { getSnapshot: () => CatchUpStackSessionSnapshot },
  returnIds: string[] = [],
) => {
  const { index, total } = catchUpStackView(
    tasks,
    'org1',
    snapshotAfterCatchUpRefusal(session.getSnapshot(), returnIds),
  )
  return `${index} of ${total}`
}

describe('Review stack progress on mobile', () => {
  it('keeps the total after the local copy drops a decided card', () => {
    const session = createCatchUpStackSession()
    expect(progress(cards, session)).toBe('1 of 6')
    session.hide({ orgId: 'org1', taskId: 'a', decision: 'keep', timezone: 'UTC' })
    session.settle({ ok: true })
    expect(progress(cards.slice(1), session)).toBe('2 of 6')
  })

  it('counts a refused card as waiting again once it returns', () => {
    const session = createCatchUpStackSession()
    session.hide({ orgId: 'org1', taskId: 'a', decision: 'keep', timezone: 'UTC' })
    session.settle({ ok: true })
    expect(progress(cards, session, ['a'])).toBe('1 of 6')
  })

  it('counts a refused occurrence card as waiting again', () => {
    const occurrence = occurrenceId({ kind: 'virtual', seriesRootId: 'series_1', slot: 1_793_500_000_000 })
    const deck = [{ _id: occurrence }, ...cards.slice(1)]
    const session = createCatchUpStackSession()
    session.hide({ orgId: 'org1', taskId: occurrence, decision: 'skip', timezone: 'UTC' })
    session.settle({ ok: true })
    expect(progress(deck.slice(1), session)).toBe('2 of 6')
    expect(progress(deck, session, ['series_1'])).toBe('1 of 6')
  })

  it('keeps the total when a refused card returns as an occurrence of a new Series', () => {
    const session = createCatchUpStackSession()
    session.hide({ orgId: 'org1', taskId: 'a', decision: 'tomorrow', timezone: 'UTC' })
    session.settle({ ok: true })
    const returned = occurrenceId({ kind: 'virtual', seriesRootId: 'a', slot: 1_793_500_000_000 })
    expect(progress([...cards.slice(1), { _id: returned }], session, ['a'])).toBe('1 of 6')
  })
})
