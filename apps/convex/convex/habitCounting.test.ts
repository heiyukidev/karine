import { describe, expect, it } from 'vitest'
import { filter, map } from 'lodash'
import { createMultiTableMockCtx, timezone } from './tasks.interactions.fixture.test'
import { backfillLink, countComplete, reverseComplete, type HabitComplete } from './lib/habitCounting'
import type { Doc, Id } from './_generated/dataModel'

const DAY = 24 * 60 * 60 * 1000

const habitRow = (_id: string, phase: Doc<'habits'>['phase'] = 'active') => ({
  _id,
  ownerId: 'user_1',
  orgId: 'org_1',
  title: _id,
  rrule: 'FREQ=DAILY;INTERVAL=1',
  target: 1,
  timezone,
  phase,
})

const setup = () => {
  const ctx = createMultiTableMockCtx({
    habits: [habitRow('gym'), habitRow('diet'), habitRow('ended', 'ended'), habitRow('archived', 'archived')],
    habitLinks: [],
    habitChecks: [],
    tasks: [],
  }) as any
  const taskId = 'task_1' as Id<'tasks'>
  const link = (habitId: string, counting = true, linkTaskId: string = taskId) =>
    ({ _id: `link_${habitId}`, ownerId: 'user_1', habitId, taskId: linkTaskId, counting }) as Doc<'habitLinks'>
  const completeAt = (at: number, completeId: string = taskId): HabitComplete => ({
    taskId,
    completeId: completeId as Id<'tasks'>,
    at,
  })
  const checksOn = (habitId: string) => filter(ctx._data.habitChecks, { habitId })
  const open = (habitId: string) => filter(checksOn(habitId), (check) => check.reversedAt === undefined)
  return { ctx, taskId, link, completeAt, checksOn, open }
}

describe('countComplete is idempotent per Habit, Complete and instant', () => {
  it('counting the same Complete twice writes one check sourced from that Complete', async () => {
    const { ctx, taskId, link, completeAt, checksOn } = setup()
    const now = Date.now()

    await countComplete(ctx, [link('gym')], completeAt(now), now)
    await countComplete(ctx, [link('gym')], completeAt(now), now)

    expect(map(checksOn('gym'), ({ at, source }) => ({ at, source }))).toEqual([
      { at: now, source: { kind: 'taskComplete', taskId, completeId: taskId } },
    ])
  })

  it('Complete on, off, on: the first check stays reversed and the new Complete counts once', async () => {
    const { ctx, link, completeAt, checksOn, open } = setup()
    const now = Date.now()

    await countComplete(ctx, [link('gym')], completeAt(now - 2), now)
    await reverseComplete(ctx, completeAt(now - 2), now - 1)
    await countComplete(ctx, [link('gym')], completeAt(now), now)
    await countComplete(ctx, [link('gym')], completeAt(now), now)

    expect(checksOn('gym')).toHaveLength(2)
    expect(map(open('gym'), 'at')).toEqual([now])
  })

  it('a reversed check stays reversed when the same Complete is counted again', async () => {
    const { ctx, link, completeAt, checksOn, open } = setup()
    const now = Date.now()
    await countComplete(ctx, [link('gym')], completeAt(now), now)
    ctx._data.habitChecks[0].reversedAt = now

    await countComplete(ctx, [link('gym')], completeAt(now), now)

    expect(checksOn('gym')).toHaveLength(1)
    expect(open('gym')).toEqual([])
  })

  it('ignores a Complete before the Habit history or after now', async () => {
    const { ctx, link, completeAt, checksOn } = setup()
    const now = Date.now()

    await countComplete(ctx, [link('gym')], completeAt(now - 10 * DAY), now)
    await countComplete(ctx, [link('gym')], completeAt(now + DAY), now)

    expect(checksOn('gym')).toEqual([])
  })

  it('writes nothing through a link that does not count, another Task’s link, or to an Ended or archived Habit', async () => {
    const { ctx, link, completeAt } = setup()
    const now = Date.now()

    await countComplete(
      ctx,
      [link('gym', false), link('diet', true, 'task_other'), link('ended'), link('archived')],
      completeAt(now),
      now,
    )

    expect(ctx._data.habitChecks).toEqual([])
  })

  it('writes one check on each counting Habit', async () => {
    const { ctx, link, completeAt, checksOn } = setup()
    const now = Date.now()

    await countComplete(ctx, [link('gym'), link('diet'), link('gym')], completeAt(now), now)

    expect(checksOn('gym')).toHaveLength(1)
    expect(checksOn('diet')).toHaveLength(1)
  })
})

describe('reverseComplete', () => {
  it('reverses that Complete on every Habit, whatever the link or phase, and leaves other checks', async () => {
    const { ctx, taskId, link, completeAt, open } = setup()
    const now = Date.now()
    await countComplete(ctx, [link('gym'), link('diet')], completeAt(now), now)
    await countComplete(ctx, [link('gym')], completeAt(now, 'slot_2'), now)
    await ctx.db.insert('habitChecks', { habitId: 'gym', at: now, source: { kind: 'done' } })
    await ctx.db.patch('diet', { phase: 'ended' })

    await reverseComplete(ctx, completeAt(now), now + 1)

    expect(open('diet')).toEqual([])
    expect(map(open('gym'), 'source')).toEqual([
      { kind: 'taskComplete', taskId, completeId: 'slot_2' },
      { kind: 'done' },
    ])
  })

  it('still finds the open check behind more reversed checks than one read page', async () => {
    const { ctx, link, completeAt, open } = setup()
    const now = Date.now()
    for (let toggle = 0; toggle < 250; toggle++) {
      await countComplete(ctx, [link('gym')], completeAt(now - 500 + toggle), now)
      await reverseComplete(ctx, completeAt(now - 500 + toggle), now)
    }
    await countComplete(ctx, [link('gym')], completeAt(now), now)

    await reverseComplete(ctx, completeAt(now), now)

    expect(open('gym')).toEqual([])
  })
})

describe('backfillLink', () => {
  it('counts the Task’s Completes once, and backfilling twice adds nothing', async () => {
    const { ctx, taskId, link, checksOn } = setup()
    const completedAt = Date.now() - DAY
    ctx._data.tasks.push(
      { _id: taskId, title: 'Gym', status: 'completed', completedAt, teamId: 'team_a', ownerId: 'user_1' },
      { _id: 'task_open', title: 'Run', status: 'active', teamId: 'team_a', ownerId: 'user_1' },
    )

    await backfillLink(ctx, link('gym'))
    await backfillLink(ctx, link('gym'))
    await backfillLink(ctx, link('diet', true, 'task_open'))

    expect(map(checksOn('gym'), 'at')).toEqual([completedAt])
    expect(checksOn('diet')).toEqual([])
  })
})
