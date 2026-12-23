/**
 * A missing session waits (GLOSSARY Offline, KAR-110). The phone's Convex client republishes its
 * connection state on every request, so the server here reports online again on each call.
 */
import { filter } from 'lodash'
import { afterEach, describe, expect, it } from 'vitest'

import { openDeviceCopy, type DeviceCopy, type Server } from '../index'
import { countingIds, manualClock, openFakeServer, openMemorySql, type ManualClock } from '../testing'

const who = { userId: 'user_a', orgId: 'org_1' }
const notAuthenticated = () =>
  new Error('[CONVEX M(tasks:createForCurrentUser)] Uncaught ConvexError: Not authenticated')

let close: () => void = () => {}
afterEach(() => close())

const openSessionless = () => {
  const memorySql = openMemorySql()
  close = memorySql.close
  const clock: ManualClock = manualClock()
  const fake = openFakeServer({ userId: who.userId, clock })
  const session = { live: false, attempts: 0 }
  const server: Server = {
    ...fake,
    createTask: async (args) => {
      session.attempts += 1
      // Bounds the loop this file guards against, so a regression fails instead of hanging.
      if (session.attempts < 50) fake.setOnline(true)
      if (!session.live) throw notAuthenticated()
      return fake.createTask(args)
    },
  }
  const copy: DeviceCopy = openDeviceCopy({ sql: memorySql.sql, server, clock, ids: countingIds() })
  return { copy, fake, clock, session }
}

describe('a missing session', () => {
  it('waits for a backoff before sending the create again, then drains the create and its follower', async () => {
    const { copy, fake, clock, session } = openSessionless()
    const scoped = copy.scope(who)
    const created = scoped.write({ type: 'createTask', create: { title: 'Call mum', teamId: 'team_inbox' } })
    const createId = created.ok ? created.id! : ''
    scoped.write({ type: 'editTask', taskId: createId, patch: { title: 'Call mum at six' } })

    copy.hold(who.userId)
    fake.setOnline(true)
    await copy.whenIdle()

    expect(session.attempts).toBe(1)
    expect(scoped.refusals.list()).toEqual([])

    clock.advance(500)
    await copy.whenIdle()
    expect(session.attempts).toBe(1)

    clock.advance(60_000)
    await copy.whenIdle()
    expect(session.attempts).toBe(2)

    session.live = true
    clock.advance(120_000)
    await copy.whenIdle()

    expect(session.attempts).toBe(3)
    const [task] = filter(fake.tasks(), { createId })
    expect(task).toMatchObject({ title: 'Call mum at six' })
    expect(scoped.refusals.list()).toEqual([])
  })
})
