/**
 * Where a Refused write shows (ADR-0010): under its card on an open Review stack that matches it,
 * otherwise once as the app-wide Alert. The Device copy runs on its test ports.
 */
import type { RefusalFeed } from '@karine/device-copy'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { isCatchUpRefusal, openRefusalRouting, type RefusalRouting } from '../refusalRouting'
import { openRefusalFixture, type RefusalFixture } from './refusalSurfaces'

let t: RefusalFixture
let routing: RefusalRouting
const stops: Array<() => void> = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  t.close()
})

const open = (taskIds?: string[]) => {
  t = openRefusalFixture(taskIds)
  routing = openRefusalRouting()
}

const startAlerts = () => {
  const alert = vi.fn()
  stops.push(routing.alert({ feed: t.copy.refusals('user_a'), alert }))
  return alert
}

const openStack = (match = isCatchUpRefusal, feed: RefusalFeed = t.scoped().refusals) =>
  routing.review(feed).open(match)

const catchUp = (taskId: string) =>
  ({ type: 'catchUp', taskId, decision: 'done', timezone: 'UTC', kind: 'startTheDay' }) as const
const edit = (taskId: string) => ({ type: 'editTask', taskId, patch: { title: 'Renamed' } }) as const

describe('the app-wide refused write Alert', () => {
  it('stays quiet for refusals from before it started, and claims them', async () => {
    open()
    await t.refuse(edit('task_1'), 'updateTask')

    const alert = startAlerts()

    expect(alert).not.toHaveBeenCalled()
    expect(t.scoped().refusals.list()).toEqual([])
  })

  it('alerts once for each refusal after it started', async () => {
    open()
    const alert = startAlerts()

    await t.refuse(edit('task_1'), 'updateTask')
    await t.refuse(edit('task_2'), 'updateTask')
    await t.accept(edit('task_3'))

    expect(alert).toHaveBeenCalledTimes(2)
    expect(t.scoped().refusals.list()).toEqual([])
  })

  it('alerts for a refusal in another org than the one on screen', async () => {
    open()
    const alert = startAlerts()

    await t.refuse(edit('other_1'), 'updateTask', 'org_2')

    expect(alert).toHaveBeenCalledTimes(1)
    expect(t.scoped('org_2').refusals.list()).toEqual([])
  })
})

describe('a Review stack', () => {
  it('shows a decision refused while it is open under the returned card, with no Alert', async () => {
    open()
    const alert = startAlerts()
    const stack = openStack()

    await t.refuse(catchUp('task_1'), 'applyCatchUp')

    expect(alert).not.toHaveBeenCalled()
    expect(stack.snapshot()).toEqual({ returnedTargetIds: ['task_1'], freshTargetIds: ['task_1'] })
    stack.close()
  })

  it('leaves other writes refused while it is open to the Alert', async () => {
    open()
    const alert = startAlerts()
    const stack = openStack()

    await t.refuse(edit('task_2'), 'updateTask')

    expect(alert).toHaveBeenCalledTimes(1)
    expect(stack.snapshot()).toEqual({ returnedTargetIds: [], freshTargetIds: [] })
    stack.close()
  })

  it('claims what it showed on close, so the Alert never says it later', async () => {
    open()
    const alert = startAlerts()
    const stack = openStack()
    await t.refuse(catchUp('task_1'), 'applyCatchUp')

    stack.close()
    await t.accept(edit('task_3'))

    expect(alert).not.toHaveBeenCalled()
    expect(t.scoped().refusals.list()).toEqual([])
    expect(stack.snapshot()).toEqual({ returnedTargetIds: [], freshTargetIds: [] })
  })

  it('leaves a decision refused after it closed to the Alert, once', async () => {
    open()
    const alert = startAlerts()
    openStack().close()

    await t.refuse(catchUp('task_1'), 'applyCatchUp')
    await t.accept(edit('task_3'))

    expect(alert).toHaveBeenCalledTimes(1)
  })

  it('returns a card refused before it opened, without saying so under it', async () => {
    open()
    await t.refuse(catchUp('task_1'), 'applyCatchUp')

    const stack = openStack()
    await t.refuse(catchUp('task_2'), 'applyCatchUp')

    expect(stack.snapshot()).toEqual({ returnedTargetIds: ['task_1', 'task_2'], freshTargetIds: ['task_2'] })
    stack.close()
  })

  it('stops saying so under a card the user decides again, until that card is refused again', async () => {
    open()
    const stack = openStack()
    await t.refuse(catchUp('task_1'), 'applyCatchUp')
    await t.refuse(catchUp('task_2'), 'applyCatchUp')
    const changed = vi.fn()
    stops.push(stack.subscribe(changed))

    stack.dismiss('task_1')

    expect(changed).toHaveBeenCalled()
    expect(stack.snapshot().freshTargetIds).toEqual(['task_2'])
    stack.dismiss()
    expect(stack.snapshot().freshTargetIds).toEqual([])

    await t.refuse(catchUp('task_1'), 'applyCatchUp')
    expect(stack.snapshot().freshTargetIds).toEqual(['task_1'])
    stack.close()
  })

  it("leaves another org's refused decision to the Alert", async () => {
    open()
    const alert = startAlerts()
    stops.push(openStack().close)

    await t.refuse(catchUp('other_1'), 'applyCatchUp', 'org_2')

    expect(alert).toHaveBeenCalledTimes(1)
    expect(t.scoped('org_2').refusals.list()).toEqual([])
  })

  it('shows other writes it names, such as a Paused Series resume, and leaves the rest to the Alert', async () => {
    open(['series_1', 'series_2'])
    const alert = startAlerts()
    const stack = openStack((refusal) => refusal.intent.type === 'reenableHabit' && refusal.targetId === 'series_1')

    await t.refuse({ type: 'reenableHabit', taskId: 'series_1' }, 'reenableHabit')
    await t.refuse({ type: 'reenableHabit', taskId: 'series_2' }, 'reenableHabit')

    expect(alert).toHaveBeenCalledTimes(1)
    expect(stack.snapshot()).toEqual({ returnedTargetIds: ['series_1'], freshTargetIds: ['series_1'] })
    stack.close()
  })
})

describe('two Review stacks open on one feed', () => {
  it('claim a refusal both show once, when the last of them closes', async () => {
    open()
    const alert = startAlerts()
    const feed = t.scoped().refusals
    const claim = vi.fn(feed.claim)
    const watched: RefusalFeed = { ...feed, claim }
    const day = openStack(isCatchUpRefusal, watched)
    const weekly = openStack(isCatchUpRefusal, watched)
    await t.refuse(catchUp('task_1'), 'applyCatchUp')

    day.close()
    day.close()

    expect(claim).not.toHaveBeenCalled()
    expect(routing.shownInline(feed.list()[0]!)).toBe(true)
    expect(weekly.snapshot().freshTargetIds).toEqual(['task_1'])

    weekly.close()

    expect(claim).toHaveBeenCalledTimes(1)
    expect(feed.list()).toEqual([])
    expect(alert).not.toHaveBeenCalled()
  })
})
