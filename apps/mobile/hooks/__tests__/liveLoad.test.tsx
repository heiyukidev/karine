/**
 * The live-load adapter against a fake Convex and a real Device copy. Convex answers a caller it
 * cannot name with `[]`, and a load is the whole truth for its lane: on 2026-11-08 a signed-out
 * load took three active Tasks off the simulator's copy. These pin who an answer may load for.
 */
import type { TaskLane } from '@karine/device-copy'
import { openTestDeviceCopy, type TestDeviceCopy } from '@karine/device-copy/testing'
import { forEach, isUndefined, map, omit, omitBy, sortBy, toPairs } from 'lodash'
import { act, createElement } from 'react'
import { create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useCatalogWatch, useLaneLoad, useOrgLoad, useShownCatalog } from '@/hooks/liveLoad'
import { usePendingWritePulse } from '@/hooks/usePendingWritePulse'

const fake = vi.hoisted(() => ({
  /** Clerk's User. */
  userId: null as string | null,
  /** Whether Convex holds a session it can name. */
  isAuthenticated: false,
  /** The server's answer by query and args; the same array until it changes, as Convex keeps it. */
  answers: new Map<string, unknown>(),
  /** Every query asked, by query and args, or `<query> skip`. */
  asked: [] as string[],
  device: undefined as TestDeviceCopy | undefined,
}))

const argsKey = (args: Record<string, unknown>): string =>
  JSON.stringify(Object.fromEntries(sortBy(toPairs(omitBy(omit(args, 'asOfMs'), isUndefined)), 0)))

vi.mock('convex/react', async () => {
  const { getFunctionName } = await import('convex/server')
  return {
    useConvexAuth: () => ({ isAuthenticated: fake.isAuthenticated, isLoading: false }),
    useQuery: (query: never, args: Record<string, unknown> | 'skip') => {
      const name = getFunctionName(query)
      if (args === 'skip') {
        fake.asked.push(`${name} skip`)
        return undefined
      }
      const key = `${name} ${argsKey(args)}`
      fake.asked.push(key)
      return fake.answers.get(key)
    },
  }
})
vi.mock('@clerk/clerk-expo', () => ({ useAuth: () => ({ userId: fake.userId, isSignedIn: fake.userId !== null }) }))
vi.mock('expo-router', () => ({ useGlobalSearchParams: () => ({ orgId: 'org_1' }) }))
vi.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
  Alert: { alert: () => {} },
  Clipboard: {},
  Linking: {},
}))
vi.mock('@/logic/deviceCopy.expo', () => ({
  getDeviceCopy: () => fake.device!.copy,
  getRefusalRouting: () => ({ alert: () => () => {} }),
}))

const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
g.IS_REACT_ACT_ENVIRONMENT = true

const mounted: ReactTestRenderer[] = []

/** Renders `hook` in a component, and re-renders it after the fake Convex or Clerk changes. */
const mount = <R,>(hook: () => R) => {
  const result = { current: undefined as R }
  const Probe = () => {
    result.current = hook()
    return null
  }
  let renderer!: ReactTestRenderer
  act(() => {
    renderer = create(createElement(Probe))
  })
  mounted.push(renderer)
  return { result, rerender: () => act(() => renderer.update(createElement(Probe))) }
}

const allActive: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1', status: 'active' } }
const sharedInbox: TaskLane = { dataSource: 'sharedInbox', query: { status: 'active' } }

const taskRow = (id: string, ownerId = 'user_a') => ({
  _id: id,
  id,
  title: id,
  teamId: 'team_backlog',
  ownerId,
  status: 'active',
  priority: 'Neutral',
})
const backlog = { _id: 'team_backlog', id: 'team_backlog', name: 'Backlog', orgId: 'org_1', isDeletable: true }

const answer = (query: string, args: Record<string, unknown>, rows: unknown[]) =>
  fake.answers.set(`${query} ${argsKey(args)}`, rows)
const answerLane = (rows: unknown[]) => answer('tasks:listForCurrentUser', { orgId: 'org_1', status: 'active' }, rows)
const answerCatalog = (lists: unknown[], tags: unknown[]) => {
  answer('teams:listForCurrentUser', {}, lists)
  answer('tags:listForCurrentUser', { status: 'active' }, tags)
}

const signIn = (userId: string) => {
  fake.userId = userId
  fake.isAuthenticated = true
}

const copyOf = (userId: string) => fake.device!.copy.scope({ userId, orgId: 'org_1' })
const idsIn = (userId: string, lane: TaskLane) =>
  sortBy(map(copyOf(userId).watch({ type: 'tasks', lane }).get().tasks, 'id'))
const askedFor = (query: string) => fake.asked.filter((key) => key.startsWith(`${query} `)).at(-1)

beforeEach(() => {
  fake.userId = null
  fake.isAuthenticated = false
  fake.answers.clear()
  fake.asked = []
  fake.device = openTestDeviceCopy()
})

afterEach(() => {
  forEach(mounted.splice(0), (renderer) => act(() => renderer.unmount()))
  fake.device?.close()
})

describe('a lane load', () => {
  const loadedLane = () => {
    signIn('user_a')
    answerLane([taskRow('task_backlog'), taskRow('task_in_backlog'), taskRow('task_sidebar')])
    return mount(() => useLaneLoad(allActive))
  }

  it("is the caller's whole answer for the lane", () => {
    const { result, rerender } = loadedLane()
    expect(idsIn('user_a', allActive)).toEqual(['task_backlog', 'task_in_backlog', 'task_sidebar'])
    expect(result.current.liveResolved).toBe(true)

    answerLane([taskRow('task_sidebar')])
    rerender()

    expect(idsIn('user_a', allActive)).toEqual(['task_sidebar'])
  })

  it.each([
    ['signed out', () => (fake.userId = null)],
    ['with a token that no longer refreshes', () => (fake.isAuthenticated = false)],
  ])("asks nothing %s, and Convex's [] leaves the lane as it was", (_, signOut) => {
    const { result, rerender } = loadedLane()

    act(() => {
      signOut()
      answerLane([])
    })
    rerender()

    expect(askedFor('tasks:listForCurrentUser')).toBe('tasks:listForCurrentUser skip')
    expect(idsIn('user_a', allActive)).toEqual(['task_backlog', 'task_in_backlog', 'task_sidebar'])
    expect(result.current.liveResolved).toBe(false)
  })

  it("does not load the last User's answer into the next User's copy", () => {
    const { result, rerender } = loadedLane()

    // Clerk names user_b while Convex still hands back the answer it gave user_a.
    fake.userId = 'user_b'
    rerender()

    expect(idsIn('user_b', allActive)).toEqual([])
    expect(result.current.liveResolved).toBe(false)

    answerLane([taskRow('task_b', 'user_b')])
    rerender()

    expect(idsIn('user_b', allActive)).toEqual(['task_b'])
    expect(idsIn('user_a', allActive)).toEqual(['task_backlog', 'task_in_backlog', 'task_sidebar'])
  })

  it('skips while the lane is loading, and keeps the Lists while they load', () => {
    copyOf('user_a').hydrate({ lane: allActive, loadedAt: 0, tasks: [taskRow('task_held')], lists: [backlog] })
    signIn('user_a')
    const { result, rerender } = mount(() => useLaneLoad(allActive))

    expect(idsIn('user_a', allActive)).toEqual(['task_held'])
    expect(result.current.liveResolved).toBe(false)

    answerLane([taskRow('task_live')])
    rerender()

    expect(idsIn('user_a', allActive)).toEqual(['task_live'])
    expect(map(copyOf('user_a').watch({ type: 'lists' }).get(), '_id')).toEqual(['team_backlog'])
  })

  it('reads the Shared Inbox query for its own lane, not the List query', () => {
    signIn('user_a')
    answer('taskSharing:listSharedInboxForCurrentUser', { status: 'active' }, [taskRow('task_shared', 'user_c')])
    const { result } = mount(() => useLaneLoad(sharedInbox))

    expect(askedFor('tasks:listForCurrentUser')).toBe('tasks:listForCurrentUser skip')
    expect(idsIn('user_a', sharedInbox)).toEqual(['task_shared'])
    expect(result.current.liveResolved).toBe(true)
  })
})

describe('the org load', () => {
  const answerOrg = () => {
    forEach(['active', 'completed', 'archived'], (status) =>
      answer('tasks:listForCurrentUser', { orgId: 'org_1', status }, [taskRow(`task_${status}`)]),
    )
    answer('tags:listForCurrentUser', { status: 'active' }, [])
  }
  const orgLane: TaskLane = { dataSource: 'listForCurrentUser', query: { orgId: 'org_1' } }

  it('waits for all five answers, then loads the whole org', () => {
    signIn('user_a')
    answerOrg()
    const { rerender } = mount(() => useOrgLoad())

    expect(copyOf('user_a').watch({ type: 'tasks', lane: orgLane }).get().status).toBe('absent')

    answer('teams:listForCurrentUser', { orgId: 'org_1' }, [backlog])
    rerender()

    expect(idsIn('user_a', orgLane)).toEqual(['task_active', 'task_archived', 'task_completed'])
    expect(map(copyOf('user_a').watch({ type: 'lists' }).get(), '_id')).toEqual(['team_backlog'])
  })

  it('asks nothing while Convex cannot name the caller, even while Clerk still names a User', () => {
    fake.userId = 'user_a'
    answerOrg()
    answer('teams:listForCurrentUser', { orgId: 'org_1' }, [])
    mount(() => useOrgLoad())

    expect(askedFor('tasks:listForCurrentUser')).toBe('tasks:listForCurrentUser skip')
    expect(askedFor('teams:listForCurrentUser')).toBe('teams:listForCurrentUser skip')
    expect(copyOf('user_a').watch({ type: 'tasks', lane: orgLane }).get().status).toBe('absent')
  })
})

describe('the Lists and Tags a screen shows', () => {
  beforeEach(() => {
    copyOf('user_a').hydrate({ lane: allActive, loadedAt: 0, tasks: [], lists: [backlog] })
    fake.device!.copy.session.rememberOrg({ userId: 'user_a', orgId: 'org_1', inboxTeamId: 'team_inbox' })
  })

  it("are the Device copy's while signed out, not Convex's empty answer", () => {
    answerCatalog([], [])
    const { result } = mount(() => useShownCatalog('lists'))

    expect(askedFor('teams:listForCurrentUser')).toBe('teams:listForCurrentUser skip')
    expect(result.current).toMatchObject({ rows: [{ _id: 'team_backlog' }], isLoading: false })
  })

  it("are the server's for the caller, and loading until it answers", () => {
    signIn('user_a')
    const { result, rerender } = mount(() => useShownCatalog('lists'))

    expect(result.current).toEqual({ rows: [], isLoading: true })

    answerCatalog([], [])
    rerender()

    expect(result.current).toEqual({ rows: [], isLoading: false })
  })

  it("fall back to the copy's rows in the drawer while the server has not answered", () => {
    signIn('user_a')
    const { result } = mount(() => useCatalogWatch('lists'))

    expect(result.current).toMatchObject({ rows: [{ _id: 'team_backlog' }], isLoading: true })
  })
})

describe('the drain', () => {
  const waitingCreate = () => {
    fake.device!.server.setOnline(true)
    copyOf('user_a').write({ type: 'createTask', create: { title: 'Local milk', teamId: 'team_inbox' } })
  }

  it('sends the waiting Create once Convex answers for its User', async () => {
    waitingCreate()
    signIn('user_a')
    mount(() => usePendingWritePulse({ userId: 'user_a' }))
    await fake.device!.copy.whenIdle()

    expect(map(fake.device!.server.tasks(), 'title')).toEqual(['Local milk'])
  })

  it.each([
    ['signed out', () => (fake.userId = 'user_a')],
    ['while Convex answers for another User', () => signIn('user_b')],
  ])('sends nothing %s, and the Create waits on the copy', async (_, session) => {
    waitingCreate()
    session()
    mount(() => usePendingWritePulse({ userId: 'user_a' }))
    await fake.device!.copy.whenIdle()

    expect(fake.device!.server.callsTo('createTask')).toEqual([])
    expect(map(copyOf('user_a').watch({ type: 'tasks', lane: allActive }).get().tasks, 'title')).toEqual(['Local milk'])
  })
})
