/**
 * A Task-list screen's projection: the Device copy's lane view through the screen's pipeline.
 * The Device copy runs on its test ports; only the projection is app code.
 */
import type { TaskLane, WriteIntent } from '@karine/device-copy'
import { openTestDeviceCopy, type TestDeviceCopy } from '@karine/device-copy/testing'
import { TaskStatus } from '@karine/types'
import { find, get, map } from 'lodash'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { projectTaskList } from '../taskListProjection'
import { resolveTaskListSurface, type ResolveTaskListSurfaceInput, type TaskListSurface } from '../taskListSurface'

const who = { userId: 'user_a', orgId: 'org_1' }

let t: TestDeviceCopy
afterEach(() => t.close())

const scoped = () => t.copy.scope(who)
const surfaceOf = (context: ResolveTaskListSurfaceInput['context']) =>
  resolveTaskListSurface({ context, orgId: 'org_1' })
const laneOf = (surface: TaskListSurface): TaskLane => ({ dataSource: surface.dataSource, query: surface.query })

const taskRow = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  _id: id,
  id,
  title,
  teamId: 'team_inbox',
  ownerId: 'user_a',
  status: 'active',
  priority: 'Neutral',
  createdAt: 1_700_000_000_000,
  ...extra,
})

const hydrate = (surface: TaskListSurface, tasks: unknown[], extra: { lists?: unknown[] } = {}) =>
  scoped().hydrate({ lane: laneOf(surface), loadedAt: t.clock.now(), tasks, ...extra })

const project = (surface: TaskListSurface, args: { socketDown: boolean; liveResolved?: boolean; nowMs?: number }) =>
  projectTaskList({
    view: scoped()
      .watch({ type: 'tasks', lane: laneOf(surface) })
      .get(),
    surface,
    socketDown: args.socketDown,
    nowMs: args.nowMs ?? t.clock.now(),
    timezone: 'UTC',
    liveResolved: args.liveResolved ?? !args.socketDown,
  })

const write = (intent: WriteIntent) => {
  const result = scoped().write(intent)
  t.clock.advance(1_000)
  return result
}

const drainRefusing = async (method: Parameters<TestDeviceCopy['server']['refuseNext']>[0]) => {
  t.server.refuseNext(method)
  t.copy.hold(who.userId)
  t.server.setOnline(true)
  await t.copy.whenIdle()
  t.server.setOnline(false)
}

const inbox = () => surfaceOf({ type: 'team', teamId: 'team_inbox' })

describe('before this phone has a Device copy of the org', () => {
  it('says tasks have not loaded while the socket is down', () => {
    t = openTestDeviceCopy()

    expect(project(inbox(), { socketDown: true })).toMatchObject({ status: 'not-loaded', origin: 'device' })
  })

  it('waits to boot while the socket is up', () => {
    t = openTestDeviceCopy()

    expect(project(inbox(), { socketDown: false, liveResolved: false })).toMatchObject({ status: 'boot' })
  })
})

it('shows the list once a live load has landed, even with the socket down', () => {
  t = openTestDeviceCopy()
  hydrate(inbox(), [taskRow('task_server', 'Buy milk')])

  const view = project(inbox(), { socketDown: true, liveResolved: true })

  expect(view).toMatchObject({ status: 'ready', origin: 'live' })
  expect(map(view.rootTasks, 'title')).toEqual(['Buy milk'])
})

describe('Virtual occurrences computed from the Series head', () => {
  const DAY_MS = 86_400_000
  const nowMs = Date.parse('2026-11-06T09:00:00.000Z')
  const slotIn = (days: number) => Date.parse('2026-11-06T18:00:00.000Z') + days * DAY_MS
  const series = { rrule: 'FREQ=WEEKLY;INTERVAL=2', timezone: 'UTC' }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: nowMs })
    t = openTestDeviceCopy()
    t.clock.set(nowMs)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const virtualCard = (slot: number, exceptionOccurrences: number[] = []) =>
    taskRow(`series_root::${slot}`, 'Water the plants', {
      dueTime: slot,
      originalOccurrenceDueTime: slot,
      recurrence: { ...series, isActive: true, rootTaskId: 'series_root', exceptionOccurrences },
      tracking: { trackingIntervals: [{ startAt: slotIn(-30) }] },
    })
  const settledRoot = () =>
    taskRow('series_root', 'Water the plants', {
      status: 'archived',
      recurrence: { ...series, isActive: false, rootTaskId: 'series_root' },
    })

  const nextSevenDays = () => surfaceOf({ type: 'next7Days' })
  const cards = (socketDown = true) => project(nextSevenDays(), { socketDown, nowMs }).rootTasks

  it.each([false, true])('shows a Series with only Virtual cards on Next 7 days (socket down: %s)', (socketDown) => {
    hydrate(nextSevenDays(), [virtualCard(slotIn(3))])

    expect(map(cards(socketDown), 'id')).toEqual([`series_root::${slotIn(3)}`])
  })

  it('stays in phase with an interval rule when the head is recovered from a later card', () => {
    hydrate(nextSevenDays(), [virtualCard(slotIn(-1)), virtualCard(slotIn(13))])

    expect(cards()).toEqual([])
  })

  it('hides a slot excepted on the Series head', () => {
    hydrate(nextSevenDays(), [virtualCard(slotIn(3), [slotIn(3)])])

    expect(cards()).toEqual([])
  })

  it('hides a slot completed offline before the server accepts it', () => {
    hydrate(nextSevenDays(), [virtualCard(slotIn(3))])

    expect(write({ type: 'completeTask', taskId: 'series_root', occurrenceDueTime: slotIn(3) })).toMatchObject({
      ok: true,
    })

    expect(cards()).toEqual([])
  })

  it('brings the card back when the server refuses that slot', async () => {
    hydrate(nextSevenDays(), [virtualCard(slotIn(3))])
    expect(write({ type: 'completeTask', taskId: 'series_root', occurrenceDueTime: slotIn(3) })).toMatchObject({
      ok: true,
    })

    await drainRefusing('completeTask')

    expect(map(cards(), 'dueTime')).toContain(slotIn(3))
  })

  it('shows an edit made on a Virtual card as one card', () => {
    hydrate(nextSevenDays(), [virtualCard(slotIn(3))])
    const before = cards()

    expect(write({ type: 'editTask', taskId: `series_root::${slotIn(3)}`, patch: { title: 'Renamed' } })).toMatchObject(
      { ok: true },
    )

    const after = cards()
    expect(after).toHaveLength(before.length)
    expect(find(after, { id: `series_root::${slotIn(3)}` })).toMatchObject({ title: 'Renamed', dueTime: slotIn(3) })
  })

  it('keeps the Series on the list when the server refuses an edit that would end it', async () => {
    hydrate(nextSevenDays(), [virtualCard(slotIn(3))])
    expect(
      write({
        type: 'editTask',
        taskId: 'series_root',
        patch: { title: 'Renamed', recurrence: { ...series, isActive: false } },
        scope: 'following',
      }),
    ).toMatchObject({ ok: true })

    await drainRefusing('updateTask')

    expect(t.server.calls).toHaveLength(1)
    expect(get(find(cards(), { dueTime: slotIn(3) }), 'title')).toBe('Water the plants')
  })

  it('keeps the live head when a load of the Archive returns the settled root row', () => {
    hydrate(nextSevenDays(), [virtualCard(slotIn(3))])

    hydrate(surfaceOf({ type: 'archived' }), [settledRoot()])

    expect(map(cards(), 'dueTime')).toContain(slotIn(3))
  })

  const orgLane = (status: TaskStatus): TaskLane => ({
    dataSource: 'listForCurrentUser',
    query: { orgId: 'org_1', status },
  })
  const hydrateOrg = (status: TaskStatus, tasks: unknown[]) =>
    scoped().hydrate({ lane: orgLane(status), loadedAt: t.clock.now(), tasks })

  it('keeps a Series whose root row settled at a peel', () => {
    hydrateOrg(TaskStatus.active, [virtualCard(slotIn(3))])

    hydrateOrg(TaskStatus.archived, [settledRoot()])

    expect(map(cards(), 'dueTime')).toContain(slotIn(3))
  })

  it('ends the Series when a full load sends its root row with no cards', () => {
    hydrate(nextSevenDays(), [virtualCard(slotIn(3))])

    hydrateOrg(TaskStatus.active, [])
    hydrateOrg(TaskStatus.archived, [settledRoot()])

    expect(cards()).toEqual([])
  })

  it('leaves Virtual cards off Completed', () => {
    const completed = surfaceOf({ type: 'completed' })

    hydrate(completed, [virtualCard(slotIn(3))])

    expect(
      scoped()
        .watch({ type: 'tasks', lane: laneOf(completed) })
        .get().tasks,
    ).toEqual([])
  })

  it('keeps a Series from another list when a load covers only the Inbox', () => {
    hydrate(nextSevenDays(), [{ ...virtualCard(slotIn(3)), teamId: 'team_other' }])

    hydrate(inbox(), [taskRow('task_inbox', 'Buy milk')])

    expect(map(cards(), 'id')).toEqual([`series_root::${slotIn(3)}`])
  })
})

describe('the Shared Inbox', () => {
  const sharedInbox = () => surfaceOf({ type: 'sharedInbox' })
  const sharedRow = (id: string, title: string) => taskRow(id, title, { teamId: 'team_foreign', ownerId: 'user_b' })

  it('shows its own rows offline after a load, apart from the ordinary lists', () => {
    t = openTestDeviceCopy()
    hydrate(sharedInbox(), [sharedRow('task_shared', 'Shared one')])
    hydrate(inbox(), [taskRow('task_team', 'Team task')])

    const view = project(sharedInbox(), { socketDown: true, liveResolved: false })

    expect(view.status).toBe('ready')
    expect(map(view.rootTasks, 'title')).toEqual(['Shared one'])
    expect(map(project(inbox(), { socketDown: true }).rootTasks, 'id')).toEqual(['task_team'])
  })
})
