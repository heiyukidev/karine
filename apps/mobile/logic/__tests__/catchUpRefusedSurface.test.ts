/**
 * A Review stack's cards when the server refuses a decision: the card returns and waits again
 * (ADR-0010 / ADR-0012). Which refusals return a card is `refusalRouting`'s.
 */
import { occurrenceId } from '@karine/types/series'
import { describe, expect, it } from 'vitest'

import { catchUpCardTargetId, snapshotAfterCatchUpRefusal } from '../catchUpRefusedSurface'

describe('catchUpRefusedSurface', () => {
  it('keeps pending handled ids and drops refused catchUp targets', () => {
    const next = snapshotAfterCatchUpRefusal(
      { handledIds: new Set(['task_a', 'task_b', 'task_c']), admittedIds: new Set(['task_a', 'task_b', 'task_c']) },
      ['task_b'],
    )
    expect([...next.handledIds].sort()).toEqual(['task_a', 'task_c'])
  })

  it('names the Series an occurrence card writes to', () => {
    expect(catchUpCardTargetId('task_1')).toBe('task_1')
    expect(
      catchUpCardTargetId(occurrenceId({ kind: 'virtual', seriesRootId: 'series_1', slot: 1_793_500_000_000 })),
    ).toBe('series_1')
  })
})
