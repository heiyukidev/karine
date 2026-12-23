import { assign } from 'lodash'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyResumeOrgEntry,
  applyTasksTabOrgEntry,
  markResumeIntent,
  mountOrgTabJumper,
  resetOrgEntryForTest,
  resolveInboxTeamForOrg,
  resolveInboxTeamIdForOrg,
  setOrgEntryAfterInteractionsRunnerForTest,
  type OrgEntryCaptureOpener,
  type OrgTabJumpName,
} from '../orgEntry'
import { RESUME_RESET_AFTER_MS } from '../lastVisit'
import {
  NOTIFICATION_DEFAULT_ACTION_IDENTIFIER,
  resetColdStartNotificationCacheForTests,
  type NotificationResponseLike,
} from '../notificationIngress'
import { resolveOrgIdFromRoute } from '../routeParams'

const inboxTeams = [
  { _id: 'team_other_org', orgId: 'org_2', isDeletable: false },
  { _id: 'team_deletable', orgId: 'org_1', isDeletable: true },
  { _id: 'team_inbox', orgId: 'org_1', isDeletable: false },
]

const readyResumeInput = {
  orgId: 'org_1',
  teams: inboxTeams,
  teamsLoading: false,
  clerkIsLoaded: true,
  isProfileLoaded: true,
  backgroundMs: null as number | null,
  coldStartHandledOrgId: null as string | null,
}

/** An open before the profile loads, from the Inbox List the device copy remembers. */
const deviceCopyResumeInput = assign({}, readyResumeInput, {
  isProfileLoaded: false,
  deviceCopyInboxTeamId: 'team_inbox',
})

const createResponse = ({
  actionIdentifier = NOTIFICATION_DEFAULT_ACTION_IDENTIFIER,
  type = 'task_due',
  taskId = 'task_1',
  requestId = 'req-1',
  data = {},
}: {
  actionIdentifier?: string
  type?: string
  taskId?: string
  requestId?: string
  data?: Record<string, unknown>
} = {}): NotificationResponseLike => ({
  actionIdentifier,
  notification: {
    request: {
      identifier: requestId,
      content: {
        data: assign({ type, taskId }, data),
      },
    },
  },
})

const createResumePorts = () => ({
  dismissCapture: vi.fn(() => undefined),
  openCapture: vi.fn(((_args: Parameters<OrgEntryCaptureOpener>[0]) => undefined) satisfies OrgEntryCaptureOpener),
  replaceRoute: vi.fn((_href: string) => undefined),
  getLastNotificationResponseAsync: vi.fn(async () => null as NotificationResponseLike | null),
})

const createJumpToMock = () => vi.fn((_name: OrgTabJumpName, _params?: Record<string, string | undefined>) => undefined)

const createTasksTabPorts = () => ({
  replaceRoute: vi.fn(),
})

describe('resolveInboxTeamForOrg', () => {
  it('prefers the non-deletable team for the org', () => {
    expect(resolveInboxTeamForOrg(inboxTeams, 'org_1')).toEqual({
      _id: 'team_inbox',
      orgId: 'org_1',
      isDeletable: false,
    })
  })

  it('falls back to the first team for the org when none is non-deletable', () => {
    expect(
      resolveInboxTeamForOrg(
        [
          { _id: 'team_other', orgId: 'org_2', isDeletable: false },
          { _id: 'team_a', orgId: 'org_1', isDeletable: true },
          { _id: 'team_b', orgId: 'org_1', isDeletable: true },
        ],
        'org_1',
      ),
    ).toEqual({ _id: 'team_a', orgId: 'org_1', isDeletable: true })
  })

  it('returns undefined when no team matches the org', () => {
    expect(resolveInboxTeamForOrg(inboxTeams, 'org_missing')).toBeUndefined()
  })
})

describe('resolveInboxTeamIdForOrg', () => {
  it('returns the inbox team id', () => {
    expect(resolveInboxTeamIdForOrg(inboxTeams, 'org_1')).toBe('team_inbox')
  })

  it('falls back to the first team id for the org when none is non-deletable', () => {
    expect(resolveInboxTeamIdForOrg([{ _id: 'team_a', orgId: 'org_1', isDeletable: true }], 'org_1')).toBe('team_a')
  })

  it('returns undefined when no team matches the org', () => {
    expect(resolveInboxTeamIdForOrg([], 'org_1')).toBeUndefined()
  })
})

describe('resolveOrgIdFromRoute', () => {
  it('uses a resolved param over the pathname', () => {
    expect(resolveOrgIdFromRoute('org_from_params', '/org/[orgId]/teams/team_1/tasks')).toBe('org_from_params')
  })

  it('reads org id from the pathname when the param is unresolved', () => {
    expect(resolveOrgIdFromRoute('[orgId]', '/org/org_from_path/teams/team_1/tasks')).toBe('org_from_path')
  })

  it('returns empty when both param and pathname are unresolved', () => {
    expect(resolveOrgIdFromRoute('[orgId]', '/org/[orgId]/teams/[teamId]/tasks')).toBe('')
  })
})

describe('applyResumeOrgEntry', () => {
  let jumpTo: ReturnType<typeof createJumpToMock>
  let unmount: () => void

  const expectNoApply = (ports: ReturnType<typeof createResumePorts>) => {
    expect(ports.dismissCapture).not.toHaveBeenCalled()
    expect(ports.openCapture).not.toHaveBeenCalled()
    expect(jumpTo).not.toHaveBeenCalled()
    expect(ports.replaceRoute).not.toHaveBeenCalled()
  }

  beforeEach(() => {
    jumpTo = createJumpToMock()
    unmount = mountOrgTabJumper({ jumpTo })
    setOrgEntryAfterInteractionsRunnerForTest((callback) => {
      callback()
    })
    resetColdStartNotificationCacheForTests()
  })

  afterEach(() => {
    unmount()
    resetOrgEntryForTest()
  })

  it('marks cold start handled before the jump can rerun the resume effect', async () => {
    const order: string[] = []
    jumpTo.mockImplementation(() => {
      order.push('jump')
    })
    const ports = assign(createResumePorts(), {
      markColdStartHandled: () => {
        order.push('handled')
      },
    })

    await applyResumeOrgEntry(readyResumeInput, ports)

    expect(order).toEqual(['handled', 'jump'])
  })

  it('marks cold start handled when an intent wins', async () => {
    markResumeIntent()
    const markColdStartHandled = vi.fn()

    const result = await applyResumeOrgEntry(readyResumeInput, assign(createResumePorts(), { markColdStartHandled }))

    expect(result).toBe('intent')
    expect(markColdStartHandled).toHaveBeenCalledTimes(1)
  })

  it('leaves cold start unhandled while the destination is not ready', async () => {
    const markColdStartHandled = vi.fn()

    const result = await applyResumeOrgEntry(
      assign({}, readyResumeInput, { teamsLoading: true }),
      assign(createResumePorts(), { markColdStartHandled }),
    )

    expect(result).toBe('skipped')
    expect(markColdStartHandled).not.toHaveBeenCalled()
  })

  it('applies Inbox and Capture on a cold start from the device copy', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(deviceCopyResumeInput, ports)

    expect(result).toBe('applied')
    expect(ports.dismissCapture).toHaveBeenCalled()
    expect(jumpTo).toHaveBeenCalledWith('(tasks)', undefined)
    expect(ports.replaceRoute).toHaveBeenCalledWith('/org/org_1/teams/team_inbox/tasks')
    expect(ports.openCapture).toHaveBeenCalledWith({
      entryPoint: 'resume',
      defaults: { teamId: 'team_inbox' },
    })
  })

  it('applies Inbox and Capture on cold start once the profile has loaded', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(readyResumeInput, ports)

    expect(result).toBe('applied')
    expect(ports.dismissCapture).toHaveBeenCalled()
    expect(jumpTo).toHaveBeenCalledWith('(tasks)', undefined)
    expect(ports.replaceRoute).toHaveBeenCalledWith('/org/org_1/teams/team_inbox/tasks')
    expect(ports.openCapture).toHaveBeenCalledWith({ entryPoint: 'resume', defaults: { teamId: 'team_inbox' } })
  })

  it('still routes to the Inbox from a settings pathname', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(
      assign({}, readyResumeInput, {
        orgId: undefined,
        pathname: '/org/org_1/settings',
      }),
      ports,
    )

    expect(result).toBe('applied')
    expect(jumpTo).toHaveBeenCalledWith('(tasks)', undefined)
    expect(ports.replaceRoute).toHaveBeenCalledWith('/org/org_1/teams/team_inbox/tasks')
    expect(ports.openCapture).toHaveBeenCalledWith({ entryPoint: 'resume', defaults: { teamId: 'team_inbox' } })
  })

  it('intent wins once: reads marked intent and skips apply', async () => {
    markResumeIntent()
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(readyResumeInput, ports)

    expect(result).toBe('intent')
    expectNoApply(ports)
  })

  it('skips when cold start was already handled', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(assign({}, readyResumeInput, { coldStartHandledOrgId: 'org_1' }), ports)

    expect(result).toBe('skipped')
    expectNoApply(ports)
  })

  it('does not reset to Inbox when navigation moves the route inside a handled org', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(
      assign({}, readyResumeInput, {
        pathname: '/org/org_1/settings',
        isProfileLoaded: false,
        deviceCopyInboxTeamId: 'team_inbox',
        coldStartHandledOrgId: 'org_1',
      }),
      ports,
    )

    expect(result).toBe('skipped')
    expectNoApply(ports)
  })

  it('runs cold start again when the org changes', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(assign({}, readyResumeInput, { coldStartHandledOrgId: 'org_2' }), ports)

    expect(result).toBe('applied')
  })

  it('skips apply when cancelled after reading intent', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(readyResumeInput, assign({}, ports, { isCancelled: () => true }))

    expect(result).toBe('skipped')
    expectNoApply(ports)
  })

  it('does not consume intent when not ready', async () => {
    markResumeIntent()
    const skipped = createResumePorts()
    expect(await applyResumeOrgEntry(assign({}, readyResumeInput, { clerkIsLoaded: false }), skipped)).toBe('skipped')

    const ready = createResumePorts()
    expect(await applyResumeOrgEntry(readyResumeInput, ready)).toBe('intent')
    expectNoApply(ready)
  })

  it('is not ready without an inbox team id', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(
      assign({}, readyResumeInput, {
        teams: [{ _id: 'team_other', orgId: 'org_2', isDeletable: false }],
      }),
      ports,
    )

    expect(result).toBe('skipped')
    expectNoApply(ports)
  })

  it('skips after consume when backgrounded under 15 minutes', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(
      assign({}, readyResumeInput, { backgroundMs: RESUME_RESET_AFTER_MS - 1 }),
      ports,
    )

    expect(result).toBe('skipped')
    expectNoApply(ports)
  })

  it('applies Inbox and Capture when backgrounded at least 15 minutes', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(
      assign({}, readyResumeInput, { backgroundMs: RESUME_RESET_AFTER_MS }),
      ports,
    )

    expect(result).toBe('applied')
    expect(jumpTo).toHaveBeenCalledWith('(tasks)', undefined)
    expect(ports.replaceRoute).toHaveBeenCalledWith('/org/org_1/teams/team_inbox/tasks')
    expect(ports.openCapture).toHaveBeenCalledWith({ entryPoint: 'resume', defaults: { teamId: 'team_inbox' } })
  })

  it('leaves a cold start where it opened when the app was left under 15 minutes ago', async () => {
    const markColdStartHandled = vi.fn()
    const ports = assign(createResumePorts(), { markColdStartHandled })
    const result = await applyResumeOrgEntry(
      assign({}, readyResumeInput, { coldStartAwayMs: RESUME_RESET_AFTER_MS - 1 }),
      ports,
    )

    expect(result).toBe('skipped')
    expect(markColdStartHandled).toHaveBeenCalled()
    expectNoApply(ports)
  })

  it('applies Inbox and Capture on a cold start 15 minutes after the app was left', async () => {
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(
      assign({}, readyResumeInput, { coldStartAwayMs: RESUME_RESET_AFTER_MS }),
      ports,
    )

    expect(result).toBe('applied')
    expect(jumpTo).toHaveBeenCalledWith('(tasks)', undefined)
  })

  it('skips without consuming when background resume is not ready', async () => {
    markResumeIntent()
    const skipped = createResumePorts()
    expect(
      await applyResumeOrgEntry(
        assign({}, readyResumeInput, {
          clerkIsLoaded: false,
          backgroundMs: RESUME_RESET_AFTER_MS,
        }),
        skipped,
      ),
    ).toBe('skipped')

    const ready = createResumePorts()
    expect(
      await applyResumeOrgEntry(assign({}, readyResumeInput, { backgroundMs: RESUME_RESET_AFTER_MS }), ready),
    ).toBe('intent')
    expectNoApply(ready)
  })

  it('does not apply skip-intent destination on background resume', async () => {
    markResumeIntent()
    const ports = createResumePorts()
    const result = await applyResumeOrgEntry(
      assign({}, readyResumeInput, { backgroundMs: RESUME_RESET_AFTER_MS }),
      ports,
    )

    expect(result).toBe('intent')
    expectNoApply(ports)
  })

  it('opens a Task from cold-start Notification ingress even when Org entry resume is not ready', async () => {
    const openTask = vi.fn()
    const getLastNotificationResponseAsync = vi.fn(async () => createResponse())
    const ports = assign({}, createResumePorts(), { openTask, getLastNotificationResponseAsync })

    const result = await applyResumeOrgEntry(assign({}, readyResumeInput, { teamsLoading: true }), ports)

    expect(result).toBe('skipped')
    expect(openTask).toHaveBeenCalledWith('task_1')
  })

  it('opens a Task and returns intent on cold-start body-tap when resume is ready', async () => {
    const openTask = vi.fn()
    const getLastNotificationResponseAsync = vi.fn(async () => createResponse())
    const ports = assign({}, createResumePorts(), { openTask, getLastNotificationResponseAsync })

    const result = await applyResumeOrgEntry(readyResumeInput, ports)

    expect(result).toBe('intent')
    expect(openTask).toHaveBeenCalledWith('task_1')
    expect(ports.openCapture).not.toHaveBeenCalled()
    expect(ports.replaceRoute).not.toHaveBeenCalled()
  })

  it('does not consume cold-start Notification ingress when cold start was already handled', async () => {
    const openTask = vi.fn()
    const getLastNotificationResponseAsync = vi.fn(async () => createResponse())
    const ports = assign({}, createResumePorts(), { openTask, getLastNotificationResponseAsync })

    const result = await applyResumeOrgEntry(assign({}, readyResumeInput, { coldStartHandledOrgId: 'org_1' }), ports)

    expect(result).toBe('skipped')
    expect(getLastNotificationResponseAsync).not.toHaveBeenCalled()
    expect(openTask).not.toHaveBeenCalled()
  })

  it('does not consume cold-start Notification ingress on background resume', async () => {
    const openTask = vi.fn()
    const getLastNotificationResponseAsync = vi.fn(async () => createResponse())
    const ports = assign({}, createResumePorts(), { openTask, getLastNotificationResponseAsync })

    await applyResumeOrgEntry(assign({}, readyResumeInput, { backgroundMs: RESUME_RESET_AFTER_MS }), ports)

    expect(getLastNotificationResponseAsync).not.toHaveBeenCalled()
    expect(openTask).not.toHaveBeenCalled()
  })

  it('skips destination apply when cancelled, leaving the cold-start Notification to the next run', async () => {
    const openTask = vi.fn()
    const ports = assign({}, createResumePorts(), {
      openTask,
      getLastNotificationResponseAsync: vi.fn(async () => createResponse()),
      isCancelled: () => true,
    })

    const result = await applyResumeOrgEntry(readyResumeInput, ports)

    expect(result).toBe('skipped')
    expect(openTask).not.toHaveBeenCalled()
    expectNoApply(ports)
  })
})

describe('applyTasksTabOrgEntry', () => {
  let jumpTo: ReturnType<typeof createJumpToMock>
  let unmount: () => void

  const focusedTabInput = {
    orgId: 'org_1',
    teams: inboxTeams,
    teamsLoading: false,
    isScreenFocused: true,
  }

  beforeEach(() => {
    jumpTo = createJumpToMock()
    unmount = mountOrgTabJumper({ jumpTo })
  })

  afterEach(() => {
    unmount()
    resetOrgEntryForTest()
  })

  it('lands on Inbox for bare /teams hop without opening Capture', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(assign({}, focusedTabInput, { pathname: '/org/org_1/teams' }), ports)

    expect(applied).toBe(true)
    expect(jumpTo).toHaveBeenCalledWith('(tasks)', undefined)
    expect(ports.replaceRoute).toHaveBeenCalledWith('/org/org_1/teams/team_inbox/tasks')
  })

  it('does not redirect when already on the inbox list route', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(
      assign({}, focusedTabInput, {
        pathname: '/org/org_1/teams/team_inbox/tasks',
        teamId: 'team_inbox',
      }),
      ports,
    )

    expect(applied).toBe(false)
    expect(ports.replaceRoute).not.toHaveBeenCalled()
  })

  it('does not redirect when inbox team id is provided in search params', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(
      assign({}, focusedTabInput, {
        pathname: '/org/org_1/teams/team_inbox/tasks',
        teamId: 'team_inbox',
      }),
      ports,
    )

    expect(applied).toBe(false)
    expect(ports.replaceRoute).not.toHaveBeenCalled()
  })

  it('does not redirect non-team task list surfaces', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(assign({}, focusedTabInput, { pathname: '/org/org_1/tasks/today' }), ports)

    expect(applied).toBe(false)
    expect(ports.replaceRoute).not.toHaveBeenCalled()
  })

  it('does not resolve a Tasks tab inbox destination on Settings', () => {
    const settingsPorts = createTasksTabPorts()
    expect(
      applyTasksTabOrgEntry(
        assign({}, focusedTabInput, { pathname: '/org/org_1/settings', teamId: '' }),
        settingsPorts,
      ),
    ).toBe(false)
    expect(settingsPorts.replaceRoute).not.toHaveBeenCalled()
  })

  it('does not replace when team tasks is mounted but another org tab is focused', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(assign({}, focusedTabInput, { isScreenFocused: false, teamId: '' }), ports)

    expect(applied).toBe(false)
    expect(ports.replaceRoute).not.toHaveBeenCalled()
  })

  it('replaces when the focused team tasks screen has no team id', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(assign({}, focusedTabInput, { teamId: '' }), ports)

    expect(applied).toBe(true)
    expect(jumpTo).toHaveBeenCalledWith('(tasks)', undefined)
    expect(ports.replaceRoute).toHaveBeenCalledWith('/org/org_1/teams/team_inbox/tasks')
  })

  it('does not replace when the focused team tasks screen still has a team id', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(assign({}, focusedTabInput, { teamId: 'team_inbox' }), ports)

    expect(applied).toBe(false)
    expect(ports.replaceRoute).not.toHaveBeenCalled()
  })

  it('falls back to teams index when mounted inbox id is missing', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(
      assign({}, focusedTabInput, {
        teams: [{ _id: 'team_other', orgId: 'org_2', isDeletable: false }],
        teamId: '',
      }),
      ports,
    )

    expect(applied).toBe(true)
    expect(jumpTo).toHaveBeenCalledWith('(tasks)', undefined)
    expect(ports.replaceRoute).toHaveBeenCalledWith('/org/org_1/teams')
  })

  it('does not replace when teams index is mounted but another org tab is focused', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(assign({}, focusedTabInput, { isScreenFocused: false }), ports)

    expect(applied).toBe(false)
    expect(ports.replaceRoute).not.toHaveBeenCalled()
  })

  it('replaces when the focused teams index has an inbox list', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(focusedTabInput, ports)

    expect(applied).toBe(true)
    expect(jumpTo).toHaveBeenCalledWith('(tasks)', undefined)
    expect(ports.replaceRoute).toHaveBeenCalledWith('/org/org_1/teams/team_inbox/tasks')
  })

  it('skips teams index apply when inbox cannot be resolved', () => {
    const ports = createTasksTabPorts()
    const applied = applyTasksTabOrgEntry(
      assign({}, focusedTabInput, {
        teams: [{ _id: 'team_other', orgId: 'org_2', isDeletable: false }],
      }),
      ports,
    )

    expect(applied).toBe(false)
    expect(ports.replaceRoute).not.toHaveBeenCalled()
  })
})
