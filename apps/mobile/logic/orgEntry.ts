import { findInboxTeam } from '@karine/task-logic/inbox'
import { assign, entries, get, includes, isEmpty, pick, reduce, trim } from 'lodash'
import { isRecentVisit } from './lastVisit'
import { applyColdStartNotificationIngress, type NotificationResponseLike } from './notificationIngress'
import { getTaskListRoute, parseCurrentContext } from './routes'
import { resolveOrgIdFromRoute } from './routeParams'

type OrgTeam = {
  _id: string
  orgId: string
  isDeletable: boolean
}

export const resolveInboxTeamForOrg = (teams: OrgTeam[], orgId: string): OrgTeam | undefined =>
  findInboxTeam(teams, { orgId })

export const resolveInboxTeamIdForOrg = (teams: OrgTeam[], orgId: string): string | undefined =>
  findInboxTeam(teams, { orgId })?._id

const isResumeReady = ({
  orgId,
  clerkIsLoaded,
  isProfileLoaded,
  teamsLoaded,
  inboxTeamId,
}: {
  orgId: string
  clerkIsLoaded: boolean
  isProfileLoaded: boolean
  teamsLoaded: boolean
  inboxTeamId?: string
}): boolean => {
  if (trim(orgId) === '' || !clerkIsLoaded || !isProfileLoaded || !teamsLoaded) {
    return false
  }
  return trim(inboxTeamId ?? '') !== ''
}

const shouldRunColdStartResumeEffect = (args: { resumeReady: boolean; coldStartAlreadyHandled: boolean }): boolean =>
  args.resumeReady && !args.coldStartAlreadyHandled

const shouldResetOnResume = ({
  awayMs,
  hasIntent,
}: {
  /** `null` = never left before, so a first launch always lands on the first screen. */
  awayMs: number | null
  hasIntent: boolean
}): boolean => {
  if (hasIntent) {
    return false
  }
  return !isRecentVisit(awayMs)
}

const buildInboxResumeNav = (orgId?: string, inboxTeamId?: string) => {
  const resolvedOrgId = trim(orgId ?? '')
  const resolvedTeamId = trim(inboxTeamId ?? '')
  if (resolvedOrgId === '' || resolvedTeamId === '') {
    return null
  }
  return getTaskListRoute(resolvedOrgId, { type: 'team', teamId: resolvedTeamId })
}

const buildInboxResumeHref = (orgId?: string, inboxTeamId?: string): string | null => {
  const nav = buildInboxResumeNav(orgId, inboxTeamId)
  if (!nav) {
    return null
  }
  return reduce(
    entries(nav.params),
    (path: string, [key, value]: [string, string]) => path.replace(`[${key}]`, value),
    String(nav.pathname),
  )
}

const ORG_TAB_JUMP_NAMES = ['settings', '(tasks)'] as const

export type OrgTabJumpName = (typeof ORG_TAB_JUMP_NAMES)[number]

type OrgTabJumpParams = Record<string, string | undefined>

type OrgTabJumper = {
  jumpTo: (name: OrgTabJumpName, params?: OrgTabJumpParams) => void
}

const isOrgTabJumpName = (name: string): name is OrgTabJumpName => includes(ORG_TAB_JUMP_NAMES, name)

export const hasOrgTabJumpTo = (
  navigation: unknown,
): navigation is { jumpTo: (name: string, params?: OrgTabJumpParams) => void } =>
  typeof navigation === 'object' &&
  navigation !== null &&
  'jumpTo' in navigation &&
  typeof (navigation as { jumpTo?: unknown }).jumpTo === 'function'

const createOrgTabJumper = (navigation: {
  jumpTo: (name: string, params?: OrgTabJumpParams) => void
}): OrgTabJumper => ({
  jumpTo: (name, params) => {
    if (isOrgTabJumpName(name)) {
      navigation.jumpTo(name, params)
    }
  },
})

export const mountOrgTabJumper = (navigation: unknown): (() => void) => {
  if (!hasOrgTabJumpTo(navigation)) {
    return () => undefined
  }
  const jumper = createOrgTabJumper(navigation)
  registerOrgTabJumper(jumper)
  return () => {
    unregisterOrgTabJumper(jumper)
  }
}

let registeredJumper: OrgTabJumper | null = null

let afterInteractionsRunner: ((callback: () => void) => void) | null = null

export const setOrgEntryAfterInteractionsRunnerForTest = (runner: ((callback: () => void) => void) | null) => {
  afterInteractionsRunner = runner
}

const scheduleAfterInteractions = (callback: () => void) => {
  if (afterInteractionsRunner) {
    afterInteractionsRunner(callback)
    return
  }
  const { InteractionManager } = require('react-native') as typeof import('react-native')
  InteractionManager.runAfterInteractions(callback)
}

const registerOrgTabJumper = (jumper: OrgTabJumper | null) => {
  registeredJumper = jumper
}

const unregisterOrgTabJumper = (jumper: OrgTabJumper) => {
  if (registeredJumper === jumper) {
    registeredJumper = null
  }
}

const tryJumpToOrgTab = (name: OrgTabJumpName, params?: OrgTabJumpParams): boolean => {
  if (!isOrgTabJumpName(name) || !registeredJumper) {
    return false
  }
  registeredJumper.jumpTo(name, params)
  return true
}

export const jumpToOrgTab = (name: OrgTabJumpName, params?: OrgTabJumpParams) => {
  if (!isOrgTabJumpName(name)) {
    return
  }

  if (tryJumpToOrgTab(name, params)) {
    return
  }

  queueMicrotask(() => {
    if (tryJumpToOrgTab(name, params)) {
      return
    }
    scheduleAfterInteractions(() => {
      tryJumpToOrgTab(name, params)
    })
  })
}

let pendingResumeIntent = false

export const markResumeIntent = () => {
  pendingResumeIntent = true
}

const consumeResumeIntent = (): boolean => {
  const hadIntent = pendingResumeIntent
  pendingResumeIntent = false
  return hadIntent
}

export const resetOrgEntryForTest = () => {
  pendingResumeIntent = false
  registeredJumper = null
  afterInteractionsRunner = null
}

type OrgEntryDestination =
  | { type: 'skip-intent' }
  | { type: 'not-ready' }
  | {
      type: 'inbox'
      inboxTeamId: string
      href: string
    }
  | {
      type: 'tasks-tab-inbox'
      href: string
    }

const resolveResumeOrgEntry = ({
  orgId,
  inboxTeamId,
  hasIntent,
}: {
  orgId: string
  inboxTeamId?: string
  hasIntent: boolean
}): OrgEntryDestination => {
  if (hasIntent) {
    return { type: 'skip-intent' }
  }

  const resolvedInboxTeamId = trim(inboxTeamId ?? '')
  if (resolvedInboxTeamId === '') {
    return { type: 'not-ready' }
  }

  const href = buildInboxResumeHref(orgId, resolvedInboxTeamId)
  if (!href) {
    return { type: 'not-ready' }
  }

  return {
    type: 'inbox',
    inboxTeamId: resolvedInboxTeamId,
    href,
  }
}

const needsTasksTabInboxRedirect = (pathname: string, teamId?: string): boolean => {
  if (pathname.endsWith('/teams')) {
    return true
  }
  const ctx = parseCurrentContext(pathname, { teamId })
  if (ctx?.type === 'team') {
    return false
  }
  return includes(pathname, '/teams/') && includes(pathname, '/tasks')
}

const shouldApplyMountedInboxReplace = ({
  isScreenFocused,
  teamId,
  orgId,
  teamsLoading,
}: {
  isScreenFocused: boolean
  teamId: string
  orgId: string
  teamsLoading: boolean
}): boolean => {
  if (!isScreenFocused) {
    return false
  }
  if (trim(teamId) !== '' || trim(orgId) === '' || teamsLoading) {
    return false
  }
  return true
}

const shouldApplyTeamsIndexInboxReplace = ({
  isScreenFocused,
  orgId,
  teamsLoaded,
  inboxTeamId,
}: {
  isScreenFocused: boolean
  orgId: string
  teamsLoaded: boolean
  inboxTeamId?: string
}): boolean => {
  if (!isScreenFocused) {
    return false
  }
  if (trim(orgId) === '' || !teamsLoaded || trim(inboxTeamId ?? '') === '') {
    return false
  }
  return true
}

const resolveTasksTabOrgEntry = ({
  pathname,
  teamId,
  orgId,
  inboxTeamId,
}: {
  pathname: string
  teamId?: string
  orgId: string
  inboxTeamId?: string
}): OrgEntryDestination | null => {
  if (!needsTasksTabInboxRedirect(pathname, teamId)) {
    return null
  }
  const resolvedInboxTeamId = inboxTeamId ?? ''
  if (resolvedInboxTeamId === '' || orgId === '') {
    return { type: 'not-ready' }
  }
  const href = buildInboxResumeHref(orgId, resolvedInboxTeamId)
  if (!href) {
    return { type: 'not-ready' }
  }
  return { type: 'tasks-tab-inbox', href }
}

export type OrgEntryCaptureOpener = (args: { entryPoint: 'resume'; defaults: { teamId: string } }) => void

const applyResumeDestination = (
  destination: OrgEntryDestination,
  ports: {
    dismissCapture: () => void
    openCapture: OrgEntryCaptureOpener
    replaceRoute: (href: string) => void
  },
): boolean => {
  if (destination.type === 'skip-intent' || destination.type === 'not-ready') {
    return false
  }

  if (destination.type === 'tasks-tab-inbox') {
    jumpToOrgTab('(tasks)')
    ports.replaceRoute(destination.href)
    return true
  }

  ports.dismissCapture()
  jumpToOrgTab('(tasks)')
  ports.replaceRoute(destination.href)
  scheduleAfterInteractions(() => {
    ports.openCapture({
      entryPoint: 'resume',
      defaults: { teamId: destination.inboxTeamId },
    })
  })
  return true
}

const applyTasksTabInboxHref = (href: string, replaceRoute: (href: string) => void): boolean => {
  jumpToOrgTab('(tasks)')
  replaceRoute(href)
  return true
}

export type OrgEntryResumeResult = 'skipped' | 'intent' | 'applied' | 'not-ready'

export type ApplyResumeOrgEntryInput = {
  orgId?: string
  rawOrgId?: string | string[]
  pathname?: string
  teams: OrgTeam[]
  teamsLoading: boolean
  clerkIsLoaded: boolean
  isProfileLoaded: boolean
  /** `null` = cold start. A number is time away in ms (background resume). */
  backgroundMs: number | null
  /** On cold start, time since the app was last left, or `null` when it never was. */
  coldStartAwayMs?: number | null
  /** The org cold start already ran for. Moving between routes in that org is not a cold start. */
  coldStartHandledOrgId: string | null
  /** Inbox List id from the device copy, used when the profile and teams have not loaded. */
  deviceCopyInboxTeamId?: string
}

export type ApplyResumeOrgEntryPorts = {
  dismissCapture: () => void
  openCapture: OrgEntryCaptureOpener
  replaceRoute: (href: string) => void
  isCancelled?: () => boolean
  /** Runs before any jump, because a jump changes the route and reruns the cold start effect at once. */
  markColdStartHandled?: () => void
  openTask?: (taskId: string) => void
  getLastNotificationResponseAsync?: () => Promise<NotificationResponseLike | null>
}

export const applyResumeOrgEntry = async (
  input: ApplyResumeOrgEntryInput,
  ports: ApplyResumeOrgEntryPorts,
): Promise<OrgEntryResumeResult> => {
  const orgId = trim(input.orgId ?? '') || resolveOrgIdFromRoute(input.rawOrgId, input.pathname)
  const storedInboxTeamId = trim(input.deviceCopyInboxTeamId ?? '')
  const openingFromDeviceCopy = !input.isProfileLoaded && storedInboxTeamId !== ''
  const inboxTeamId = openingFromDeviceCopy ? storedInboxTeamId : resolveInboxTeamIdForOrg(input.teams, orgId)
  const teamsLoaded = openingFromDeviceCopy || (!input.teamsLoading && !isEmpty(input.teams))
  const resumeReady = isResumeReady({
    orgId,
    clerkIsLoaded: input.clerkIsLoaded,
    isProfileLoaded: openingFromDeviceCopy || input.isProfileLoaded,
    teamsLoaded,
    inboxTeamId,
  })
  const isColdStart = input.backgroundMs === null
  const coldStartAlreadyHandled = input.coldStartHandledOrgId === orgId

  if (isColdStart && !coldStartAlreadyHandled) {
    await applyColdStartNotificationIngress(
      assign({ markResumeIntent }, pick(ports, ['isCancelled', 'openTask', 'getLastNotificationResponseAsync'])),
    )
    if (get(ports, 'isCancelled')?.()) {
      return 'skipped'
    }
  }

  if (isColdStart) {
    if (
      !shouldRunColdStartResumeEffect({
        resumeReady,
        coldStartAlreadyHandled,
      })
    ) {
      return 'skipped'
    }
  } else if (!resumeReady) {
    return 'skipped'
  }

  const hasIntent = consumeResumeIntent()
  if (get(ports, 'isCancelled')?.()) {
    return 'skipped'
  }

  const destination = resolveResumeOrgEntry({
    orgId,
    inboxTeamId,
    hasIntent,
  })

  if (destination.type !== 'not-ready') {
    get(ports, 'markColdStartHandled')?.()
  }

  if (destination.type === 'skip-intent') {
    return 'intent'
  }

  if (
    !shouldResetOnResume({
      awayMs: isColdStart ? (input.coldStartAwayMs ?? null) : input.backgroundMs,
      hasIntent: false,
    })
  ) {
    return 'skipped'
  }

  return applyResumeDestination(destination, {
    dismissCapture: ports.dismissCapture,
    openCapture: ports.openCapture,
    replaceRoute: ports.replaceRoute,
  })
    ? 'applied'
    : 'not-ready'
}

export type ApplyTasksTabOrgEntryInput = {
  orgId: string
  teams: OrgTeam[]
  teamsLoading: boolean
  isScreenFocused: boolean
  pathname?: string
  teamId?: string
}

export type ApplyTasksTabOrgEntryPorts = {
  replaceRoute: (href: string) => void
}

export const applyTasksTabOrgEntry = (
  input: ApplyTasksTabOrgEntryInput,
  ports: ApplyTasksTabOrgEntryPorts,
): boolean => {
  const inboxTeamId = resolveInboxTeamIdForOrg(input.teams, input.orgId)

  if (input.pathname !== undefined) {
    if (!input.isScreenFocused || trim(input.orgId) === '' || input.teamsLoading) {
      return false
    }
    const destination = resolveTasksTabOrgEntry({
      pathname: input.pathname,
      teamId: input.teamId,
      orgId: input.orgId,
      inboxTeamId,
    })
    if (!destination || destination.type !== 'tasks-tab-inbox') {
      return false
    }
    return applyTasksTabInboxHref(destination.href, ports.replaceRoute)
  }

  if (input.teamId !== undefined) {
    if (
      !shouldApplyMountedInboxReplace({
        isScreenFocused: input.isScreenFocused,
        teamId: input.teamId,
        orgId: input.orgId,
        teamsLoading: input.teamsLoading,
      })
    ) {
      return false
    }

    const resolvedInboxTeamId = trim(inboxTeamId ?? '')
    if (resolvedInboxTeamId === '') {
      jumpToOrgTab('(tasks)')
      ports.replaceRoute(`/org/${input.orgId}/teams`)
      return true
    }

    const href = buildInboxResumeHref(input.orgId, resolvedInboxTeamId)
    if (!href) {
      return false
    }
    return applyTasksTabInboxHref(href, ports.replaceRoute)
  }

  if (
    !shouldApplyTeamsIndexInboxReplace({
      isScreenFocused: input.isScreenFocused,
      orgId: input.orgId,
      teamsLoaded: !input.teamsLoading,
      inboxTeamId,
    })
  ) {
    return false
  }

  const href = buildInboxResumeHref(input.orgId, inboxTeamId)
  if (!href) {
    return false
  }
  return applyTasksTabInboxHref(href, ports.replaceRoute)
}
