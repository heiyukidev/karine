import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Cause, Effect, Exit, Layer, Option } from 'effect'
import { assign, get } from 'lodash'
import { DateTime } from 'luxon'
import { TaskStatus } from '@karine/types'
import { GoogleCalendarApi } from '../services/GoogleCalendarApi'
import { GoogleAuthService } from '../services/GoogleAuthService'
import type { GoogleEvent } from '../../../modules/google-sync-domain'

vi.mock('../../../modules/convex', () => ({
  convexUsers: { getById: vi.fn() },
  convexTeams: { getById: vi.fn(), listByMember: vi.fn() },
  convexTasks: {
    findByGoogleEventStatus: vi.fn(),
    createAdmin: vi.fn(),
    updateAdmin: vi.fn(),
    archiveByGoogleSeries: vi.fn(),
  },
  convexGoogleAccounts: { getById: vi.fn() },
  validateConvexTeamAccess: vi.fn(),
}))

vi.mock('../../../modules/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock('@clerk/backend', () => ({
  createClerkClient: vi.fn(() => ({
    users: { getUser: vi.fn() },
  })),
}))

import { convexUsers, convexTeams, convexTasks, convexGoogleAccounts } from '../../../modules/convex'
import { syncWithDBE } from './google-sync-db'

const user = {
  _id: 'user_1',
  id: 'user_1',
  email: 'a@b.com',
}

const inboxTeam = {
  _id: 'team_inbox',
  isDeletable: false,
  name: 'Inbox',
}

const googleCalendar = {
  _id: 'cal_1',
  userId: 'user_1',
  googleAccountId: 'acc_1',
  calendarId: 'primary',
  calendarName: 'Primary',
}

const googleAccount = {
  _id: 'acc_1',
  userId: 'user_1',
  refresh_token: 'refresh',
  accountEmail: 'a@b.com',
}

const futureStart = DateTime.now().plus({ days: 7 })
const futureEnd = futureStart.plus({ hours: 1 })
const pastStart = DateTime.now().minus({ days: 7 })
const pastEnd = pastStart.plus({ hours: 1 })
const nextInstanceStart = DateTime.now().plus({ days: 1 })

const googleEvent = (overrides: Record<string, unknown> = {}): GoogleEvent =>
  assign(
    {
      id: 'evt_1',
      status: 'confirmed',
      summary: 'Standup',
      start: { dateTime: futureStart.toISO()!, timeZone: 'UTC' },
      end: { dateTime: futureEnd.toISO()!, timeZone: 'UTC' },
      attendees: [],
      startUnix: futureStart.toMillis(),
      endUnix: futureEnd.toMillis(),
    },
    overrides,
  )

const createdTask = {
  _id: 'task_created',
  title: 'Standup',
  ownerId: user.id,
  teamId: inboxTeam._id,
  status: TaskStatus.active,
}

const existingActiveTask = {
  _id: 'task_1',
  title: 'Standup',
  ownerId: user.id,
  teamId: inboxTeam._id,
  status: TaskStatus.active,
  googleEvent: { eventId: 'evt_1', calendarId: 'primary' },
}

const existingCompletedTask = assign({}, existingActiveTask, {
  status: TaskStatus.completed,
})

const TestGoogleAuthService = Layer.succeed(GoogleAuthService, {
  getAccessToken: () => Effect.succeed('test-token'),
  exchangeCode: () => Effect.succeed({ refreshToken: 'rt', scope: 'calendar' }),
  getUserInfo: () => Effect.succeed({ email: 'a@b.com' }),
})

const defaultCalendarApi = {
  getEvents: () =>
    Effect.succeed({
      events: [],
      nextSyncToken: undefined,
      nextPageToken: undefined,
    }),
  getEventById: () => Effect.succeed(null),
  watchCalendar: () => Effect.succeed({ resourceId: 'r', expiration: 'e' }),
  stopChannel: () => Effect.succeed(void 0),
  listCalendars: () => Effect.succeed([]),
  getInstances: () => Effect.succeed([]),
}

const makeTestGoogleCalendarApi = (overrides: Record<string, unknown> = {}) =>
  Layer.succeed(GoogleCalendarApi, {
    ...defaultCalendarApi,
    ...overrides,
  } as any)

const run = <A, E>(
  effect: Effect.Effect<A, E, GoogleCalendarApi | GoogleAuthService>,
  calendarLayer: Layer.Layer<GoogleCalendarApi, never, never> = makeTestGoogleCalendarApi(),
) => Effect.runPromise(Effect.provide(effect, Layer.mergeAll(TestGoogleAuthService, calendarLayer)))

const runExit = <A, E>(
  effect: Effect.Effect<A, E, GoogleCalendarApi | GoogleAuthService>,
  calendarLayer: Layer.Layer<GoogleCalendarApi, never, never> = makeTestGoogleCalendarApi(),
) => Effect.runPromiseExit(Effect.provide(effect, Layer.mergeAll(TestGoogleAuthService, calendarLayer)))

const expectConvexLookupFailure = async (
  effect: Effect.Effect<unknown, unknown, GoogleCalendarApi | GoogleAuthService>,
  expected: { operation: string; entityId?: string },
) => {
  const exit = await runExit(effect)
  expect(Exit.isFailure(exit)).toBe(true)
  if (!Exit.isFailure(exit)) return

  const err = Option.getOrUndefined(Cause.findErrorOption(exit.cause))

  expect(err).toMatchObject({ _tag: 'ConvexLookupError', ...expected })
}

describe('syncWithDBE', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(convexUsers.getById).mockResolvedValue({ _id: user.id } as any)
    vi.mocked(convexTeams.listByMember).mockResolvedValue([inboxTeam] as any)
    vi.mocked(convexTasks.findByGoogleEventStatus).mockResolvedValue({
      status: 'ok',
      data: { task: null, strategy: 'none' },
    } as any)
    vi.mocked(convexTasks.createAdmin).mockResolvedValue(createdTask as any)
    vi.mocked(convexTasks.updateAdmin).mockResolvedValue(existingActiveTask as any)
    vi.mocked(convexTasks.archiveByGoogleSeries).mockResolvedValue(1 as any)
    vi.mocked(convexGoogleAccounts.getById).mockResolvedValue(googleAccount as any)
  })

  it('creates a Task when findByGoogleEventStatus returns no match', async () => {
    const event = googleEvent()

    const result = await run(syncWithDBE(event, googleCalendar as any, user))

    expect(convexTasks.createAdmin).toHaveBeenCalledTimes(1)
    expect(get(vi.mocked(convexTasks.createAdmin).mock.calls, [0, 0, 'ownerId'])).toBe(user.id)
    expect(get(vi.mocked(convexTasks.createAdmin).mock.calls, [0, 0, 'teamId'])).toBe(inboxTeam._id)
    expect(get(vi.mocked(convexTasks.createAdmin).mock.calls, [0, 0, 'googleEvent', 'eventId'])).toBe(event.id)
    expect(result).toEqual(createdTask)
  })

  it('fails and does not create when findByGoogleEventStatus is unavailable', async () => {
    vi.mocked(convexTasks.findByGoogleEventStatus).mockResolvedValue({
      status: 'unavailable',
    } as any)

    const event = googleEvent()
    await expectConvexLookupFailure(syncWithDBE(event, googleCalendar as any, user), {
      operation: 'findByGoogleEventStatus',
      entityId: event.id,
    })

    expect(convexTasks.createAdmin).not.toHaveBeenCalled()
    expect(convexTasks.updateAdmin).not.toHaveBeenCalled()
  })

  it('fails when createAdmin returns null', async () => {
    vi.mocked(convexTasks.createAdmin).mockResolvedValue(null as any)

    const event = googleEvent()
    await expectConvexLookupFailure(syncWithDBE(event, googleCalendar as any, user), {
      operation: 'tasks.createAdmin',
      entityId: event.id,
    })
  })

  it('fails when no team is found for create', async () => {
    vi.mocked(convexTeams.listByMember).mockResolvedValue([] as any)

    await expectConvexLookupFailure(syncWithDBE(googleEvent(), googleCalendar as any, user), {
      operation: 'getInboxTeamForUser',
      entityId: user.id,
    })

    expect(convexTasks.createAdmin).not.toHaveBeenCalled()
  })

  it('patches an existing active Task via updateAdmin with cascadeStatus', async () => {
    vi.mocked(convexTasks.findByGoogleEventStatus).mockResolvedValue({
      status: 'ok',
      data: { task: existingActiveTask, strategy: 'eventId' },
    } as any)
    const patched = assign({}, existingActiveTask, { title: 'Standup' })
    vi.mocked(convexTasks.updateAdmin).mockResolvedValue(patched as any)

    const result = await run(syncWithDBE(googleEvent(), googleCalendar as any, user))

    expect(convexTasks.createAdmin).not.toHaveBeenCalled()
    expect(convexTasks.updateAdmin).toHaveBeenCalledWith({
      taskId: existingActiveTask._id,
      patch: expect.any(Object),
      cascadeStatus: true,
      cascadeTeamId: false,
    })
    expect(result).toEqual(patched)
  })

  it('fails when updateAdmin returns null on an active Task', async () => {
    vi.mocked(convexTasks.findByGoogleEventStatus).mockResolvedValue({
      status: 'ok',
      data: { task: existingActiveTask, strategy: 'eventId' },
    } as any)
    vi.mocked(convexTasks.updateAdmin).mockResolvedValue(null as any)

    await expectConvexLookupFailure(syncWithDBE(googleEvent(), googleCalendar as any, user), {
      operation: 'tasks.updateAdmin',
      entityId: existingActiveTask._id,
    })
  })

  it('skips field patch when the existing Task is completed and the owner matches', async () => {
    vi.mocked(convexTasks.findByGoogleEventStatus).mockResolvedValue({
      status: 'ok',
      data: { task: existingCompletedTask, strategy: 'eventId' },
    } as any)

    const result = await run(syncWithDBE(googleEvent(), googleCalendar as any, user))

    expect(convexTasks.updateAdmin).not.toHaveBeenCalled()
    expect(convexTasks.createAdmin).not.toHaveBeenCalled()
    expect(result).toEqual(existingCompletedTask)
  })

  it('fails when owner repair updateAdmin returns null on a terminal Task', async () => {
    const mismatchedOwner = assign({}, existingCompletedTask, { ownerId: 'other_user' }) as {
      _id: string
    }
    vi.mocked(convexTasks.findByGoogleEventStatus).mockResolvedValue({
      status: 'ok',
      data: { task: mismatchedOwner, strategy: 'eventId' },
    } as any)
    vi.mocked(convexTasks.updateAdmin).mockResolvedValue(null as any)

    await expectConvexLookupFailure(syncWithDBE(googleEvent(), googleCalendar as any, user), {
      operation: 'tasks.updateAdmin',
      entityId: mismatchedOwner._id,
    })
  })

  it('archives the series when a cancelled series master is persisted', async () => {
    const event = googleEvent({
      status: 'cancelled',
      recurrence: ['RRULE:FREQ=WEEKLY'],
    })

    await run(syncWithDBE(event, googleCalendar as any, user))

    expect(convexTasks.archiveByGoogleSeries).toHaveBeenCalledWith(
      expect.objectContaining({
        seriesId: event.id,
        ownerId: user.id,
      }),
    )
  })

  it('uses the next Google instance times when an overdue recurring Event is persisted', async () => {
    const getInstances = vi.fn(() =>
      Effect.succeed([
        googleEvent({
          id: 'evt_1_next',
          start: { dateTime: nextInstanceStart.toISO()!, timeZone: 'UTC' },
          end: { dateTime: nextInstanceStart.plus({ hours: 1 }).toISO()!, timeZone: 'UTC' },
        }),
      ]),
    )
    const event = googleEvent({
      recurrence: ['RRULE:FREQ=DAILY'],
      start: { dateTime: pastStart.toISO()!, timeZone: 'UTC' },
      end: { dateTime: pastEnd.toISO()!, timeZone: 'UTC' },
    })

    const result = await run(
      syncWithDBE(event, googleCalendar as any, user),
      makeTestGoogleCalendarApi({ getInstances }),
    )

    expect(getInstances).toHaveBeenCalledWith(
      expect.objectContaining({
        accessToken: 'test-token',
        calendarId: googleCalendar.calendarId,
        eventId: event.id,
        maxResults: 1,
      }),
    )
    expect(convexTasks.createAdmin).toHaveBeenCalledTimes(1)
    expect(get(vi.mocked(convexTasks.createAdmin).mock.calls, [0, 0, 'ownerId'])).toBe(user.id)
    expect(get(vi.mocked(convexTasks.createAdmin).mock.calls, [0, 0, 'teamId'])).toBe(inboxTeam._id)
    expect(get(vi.mocked(convexTasks.createAdmin).mock.calls, [0, 0, 'googleEvent', 'eventId'])).toBe(event.id)
    expect(get(vi.mocked(convexTasks.createAdmin).mock.calls, [0, 0, 'dueTime'])).toBe(nextInstanceStart.toMillis())
    expect(result).toEqual(createdTask)
  })

  it('skips create when buildGoogleEventTaskCreate marks the Event as skip', async () => {
    const event = googleEvent({
      status: 'cancelled',
      start: { dateTime: pastStart.toISO()!, timeZone: 'UTC' },
      end: { dateTime: pastEnd.toISO()!, timeZone: 'UTC' },
    })

    const result = await run(syncWithDBE(event, googleCalendar as any, user))

    expect(convexTasks.createAdmin).not.toHaveBeenCalled()
    expect(convexTasks.updateAdmin).not.toHaveBeenCalled()
    expect(result).toBeNull()
  })

  it('skips when the next occurrence of an overdue recurring Event cannot be found', async () => {
    const event = googleEvent({
      recurrence: ['RRULE:FREQ=DAILY'],
      start: { dateTime: pastStart.toISO()!, timeZone: 'UTC' },
      end: { dateTime: pastEnd.toISO()!, timeZone: 'UTC' },
    })

    const result = await run(
      syncWithDBE(event, googleCalendar as any, user),
      makeTestGoogleCalendarApi({ getInstances: () => Effect.succeed([]) }),
    )

    expect(convexTasks.createAdmin).not.toHaveBeenCalled()
    expect(convexTasks.updateAdmin).not.toHaveBeenCalled()
    expect(result).toBeNull()
  })
})
