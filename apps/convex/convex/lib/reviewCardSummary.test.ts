import { occurrenceId } from '@karine/types/series'
import { describe, expect, it } from 'vitest'
import type { CatchUpBacklogCard } from './catchUp'
import { summarizeReviewCards } from './reviewCardSummary'

const viewerUserId = 'user_1'
const timezone = 'Europe/Paris'

const card = (overrides: Partial<CatchUpBacklogCard>): CatchUpBacklogCard =>
  ({
    _id: 'task_1',
    ownerId: viewerUserId,
    teamId: 'team_1',
    teamName: 'Inbox',
    status: 'active',
    title: 'Pay rent',
    ...overrides,
  }) as CatchUpBacklogCard

describe('summarizeReviewCards', () => {
  it('lists Late cards first with local starts and the decisions each card allows', () => {
    const slot = Date.UTC(2026, 0, 15, 7, 30)
    const summary = summarizeReviewCards(
      {
        overdue: [card({ _id: 'late_1', title: 'Pay rent', dueTime: Date.UTC(2026, 0, 13, 23, 0) })],
        dueToday: [
          card({
            _id: 'shared_1',
            ownerId: 'owner_2',
            teamName: 'Family',
            title: 'Book flights',
            dueTime: Date.UTC(2026, 0, 15, 15, 0),
          }),
          card({
            _id: occurrenceId({ kind: 'virtual', seriesRootId: 'series_1', slot }),
            title: 'Stretch',
            dueTime: slot,
            recurrence: { rrule: 'FREQ=DAILY', timezone, isActive: true },
          } as Partial<CatchUpBacklogCard>),
        ],
      },
      { kind: 'closeOut', viewerUserId, timezone },
    )

    expect(summary).toEqual({
      kind: 'closeOut',
      lateCount: 1,
      startingTodayCount: 2,
      cards: [
        {
          taskId: 'late_1',
          title: 'Pay rent',
          listName: 'Inbox',
          bucket: 'late',
          start: '2026-01-14',
          isOwner: true,
          isSeries: false,
          decisions: ['tomorrow', 'pickDate', 'keep', 'done', 'archive'],
        },
        {
          taskId: 'shared_1',
          title: 'Book flights',
          listName: 'Family',
          bucket: 'startingToday',
          start: '2026-01-15 16:00',
          isOwner: false,
          isSeries: false,
          decisions: ['keep', 'done'],
        },
        {
          taskId: `series_1::${slot}`,
          title: 'Stretch',
          listName: 'Inbox',
          bucket: 'startingToday',
          start: '2026-01-15 08:30',
          isOwner: true,
          isSeries: true,
          decisions: ['done', 'skip'],
        },
      ],
    })
  })

  it('offers a teammate in Start the day only today, delay and done', () => {
    const summary = summarizeReviewCards(
      { overdue: [card({ ownerId: 'owner_2', dueTime: Date.UTC(2026, 0, 13, 23, 0) })], dueToday: [] },
      { kind: 'startTheDay', viewerUserId, timezone },
    )

    expect(summary.cards[0]?.decisions).toEqual(['today', 'delay', 'done'])
  })
})
