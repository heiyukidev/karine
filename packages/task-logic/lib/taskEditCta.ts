import { TaskStatus } from '@karine/types'
import { hasTracking, isFutureSlot, occurrenceWriteArgs } from '@karine/types/series'
import { assign, filter, get, isNil, map, pick } from 'lodash'
import {
  assembleTaskEditChromeRenderPlan,
  isGoogleLockedTask,
  type TaskEditChromeRenderPlan,
  type TaskEditShareRole,
  type TaskEditShareState,
} from './taskEditChrome'
import { shareWriteErrorMessage } from './shareChromeCore'

export const FUTURE_SLOT_NOTICE = "You can complete this when it's due"

export type DestructiveScopeMutationArgs = {
  taskId: string
  occurrenceDueTime?: number
}

type UnarchiveConfirmButton = {
  text: string
  style?: 'cancel' | 'default' | 'destructive'
  role: 'cancel' | 'confirm'
}

export type UnarchiveMutationArgs = {
  taskId: string
}

type UnarchiveSkipPlan = {
  kind: 'skip'
}

type UnarchiveMutationOutcome = {
  args: UnarchiveMutationArgs
  successToast: string
  alertTitle: string
  errorFallback: string
}

type UnarchiveConfirmSeriesPlan = UnarchiveMutationOutcome & {
  kind: 'confirm-series'
  title: string
  body: string
  buttons: UnarchiveConfirmButton[]
}

type UnarchiveRunDirectPlan = UnarchiveMutationOutcome & {
  kind: 'run-direct'
}

type UnarchivePlan = UnarchiveSkipPlan | UnarchiveConfirmSeriesPlan | UnarchiveRunDirectPlan

const MUTATION_OUTCOME = {
  successToast: 'Task unarchived successfully',
  alertTitle: 'Error',
  errorFallback: 'Something went wrong. Please try again.',
} as const

const SERIES_CONFIRM = {
  title: 'Restore series',
  body: 'Restore the entire recurring series? This will unarchive every archived occurrence in the series.',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Restore', role: 'confirm' },
  ],
} as const satisfies { title: string; body: string; buttons: UnarchiveConfirmButton[] }

const unarchiveScopeKind = (unarchiveScope: unknown): unknown =>
  typeof unarchiveScope === 'string' ? unarchiveScope : get(unarchiveScope, 'scope')

const resolveUnarchivePlan = (baseTaskId: string | undefined, unarchiveScope: unknown): UnarchivePlan => {
  if (!baseTaskId || !unarchiveScope) {
    return { kind: 'skip' }
  }

  const outcome = assign({}, MUTATION_OUTCOME, { args: { taskId: baseTaskId } })

  if (unarchiveScopeKind(unarchiveScope) === 'series') {
    return assign({ kind: 'confirm-series' as const }, SERIES_CONFIRM, outcome)
  }

  return assign({ kind: 'run-direct' as const }, outcome)
}

type TaskEditDestructiveInput = {
  baseTaskId: string | undefined
  occurrenceDueTime?: number
  deleteScope?: TaskEditDeleteScope
}

type TaskEditDestructiveAdapters = {
  mutate: (args: DestructiveScopeMutationArgs) => Promise<unknown>
  presentAlert: (title: string, message: string) => void
  onDismiss: () => void
}

export type TaskEditDestructiveResult = { skipped: true } | { success: true } | { error: unknown }

export type TaskEditConfirm = {
  title: string
  body: string
  buttons: UnarchiveConfirmButton[]
}

type TaskEditDeleteAdapters = TaskEditDestructiveAdapters & {
  presentConfirm: (confirm: TaskEditConfirm) => Promise<boolean>
}

type TaskEditUnarchiveInput = {
  baseTaskId: string | undefined
  unarchiveScope: unknown
}

type TaskEditUnarchiveAdapters = {
  mutate: (args: UnarchiveMutationArgs) => Promise<unknown>
  presentConfirm: (confirm: TaskEditConfirm) => Promise<boolean>
  presentToast: (message: string) => void
  presentAlert: (title: string, message: string) => void
  onDismiss: () => void
}

export type TaskEditUnarchiveResult = { skipped: true } | { success: true } | { error: unknown }

export type TaskEditMyDoneMutationArgs = {
  taskId: string
  myDone: boolean
}

type TaskEditMyDoneInput = {
  baseTaskId: string | undefined
  myDone: boolean
}

type TaskEditMyDoneAdapters = {
  mutate: (args: TaskEditMyDoneMutationArgs) => Promise<unknown>
  presentToast: (message: string) => void
  presentAlert: (title: string, message: string) => void
}

export type TaskEditMyDoneResult = { skipped: true } | { success: true } | { error: unknown }

export type TaskEditPauseResult = { skipped: true } | { success: true } | { error: unknown }

type TaskEditPauseInput = {
  taskId: string | undefined
  isPending: boolean
}

type TaskEditPauseAdapters = {
  mutate: (args: { taskId: string }) => Promise<void>
  presentToast: (message: string) => void
  presentAlert: (title: string, message: string) => void
  onDismiss: () => void
}

type TaskEditRecurrenceToggleCopy = {
  successToast: string
  errorFallback: string
}

const PAUSE_COPY: TaskEditRecurrenceToggleCopy = {
  successToast: 'Recurrence ended',
  errorFallback: 'Unable to end this recurrence',
}

const RESUME_COPY: TaskEditRecurrenceToggleCopy = {
  successToast: 'Recurrence resumed',
  errorFallback: 'Unable to resume this recurrence',
}

const runTaskEditRecurrenceToggle = async (
  input: TaskEditPauseInput,
  adapters: TaskEditPauseAdapters,
  copy: TaskEditRecurrenceToggleCopy,
): Promise<TaskEditPauseResult> => {
  const taskId = get(input, 'taskId')
  if (!taskId || get(input, 'isPending')) {
    return { skipped: true }
  }

  try {
    await adapters.mutate({ taskId })
    adapters.presentToast(copy.successToast)
    adapters.onDismiss()
    return { success: true }
  } catch (error) {
    adapters.presentAlert(DESTRUCTIVE_ALERT_TITLE, error instanceof Error ? error.message : copy.errorFallback)
    return { error }
  }
}

const DESTRUCTIVE_ALERT_TITLE = 'Error'
const DESTRUCTIVE_ERROR_FALLBACK = 'Something went wrong. Please try again.'

const DELETE_CONFIRM_BUTTONS = [
  { text: 'Cancel', style: 'cancel', role: 'cancel' },
  { text: 'Delete', style: 'destructive', role: 'confirm' },
] as const

type TaskEditDeleteScope = 'task' | 'occurrence' | 'series'

/** The confirm names what the delete removes: one occurrence of a running Series, or the whole Series from its own Task. */
const DELETE_CONFIRMS: Record<TaskEditDeleteScope, TaskEditConfirm> = {
  task: {
    title: 'Delete task',
    body: 'Are you sure you want to delete this task?',
    buttons: [...DELETE_CONFIRM_BUTTONS],
  },
  occurrence: {
    title: 'Delete this occurrence',
    body: 'Only this occurrence is deleted. The rest of the Series stays.',
    buttons: [...DELETE_CONFIRM_BUTTONS],
  },
  series: {
    title: 'Delete Series',
    body: 'Every occurrence of this Series is deleted.',
    buttons: [...DELETE_CONFIRM_BUTTONS],
  },
}

const MY_DONE_ALERT_TITLE = 'Error'
const MY_DONE_ERROR_FALLBACK = 'Unable to update My Done.'
const MY_DONE_SUCCESS_TOAST = {
  marked: 'Marked as My Done',
  cleared: 'My Done cleared',
} as const

const getMyDoneErrorMessage = (error: unknown): string => shareWriteErrorMessage(error, MY_DONE_ERROR_FALLBACK)

const runTaskEditDestructive = async (
  input: TaskEditDestructiveInput,
  adapters: TaskEditDestructiveAdapters,
): Promise<TaskEditDestructiveResult> => {
  const baseTaskId = get(input, 'baseTaskId')
  if (!baseTaskId) {
    return { skipped: true }
  }

  const occurrenceDueTime = get(input, 'occurrenceDueTime')
  const args: DestructiveScopeMutationArgs =
    typeof occurrenceDueTime === 'number'
      ? assign({ taskId: baseTaskId }, { occurrenceDueTime })
      : { taskId: baseTaskId }

  try {
    await adapters.mutate(args)
    adapters.onDismiss()
    return { success: true }
  } catch (error) {
    adapters.presentAlert(DESTRUCTIVE_ALERT_TITLE, DESTRUCTIVE_ERROR_FALLBACK)
    return { error }
  }
}

const runTaskEditArchive = runTaskEditDestructive
const runTaskEditComplete = runTaskEditDestructive

const runTaskEditDelete = async (
  input: TaskEditDestructiveInput,
  adapters: TaskEditDeleteAdapters,
): Promise<TaskEditDestructiveResult> => {
  const baseTaskId = get(input, 'baseTaskId')
  if (!baseTaskId) {
    return { skipped: true }
  }

  const confirmed = await adapters.presentConfirm(DELETE_CONFIRMS[get(input, 'deleteScope') ?? 'task'])
  if (!confirmed) {
    return { skipped: true }
  }

  return runTaskEditDestructive(input, adapters)
}

const runTaskEditMyDone = async (
  input: TaskEditMyDoneInput,
  adapters: TaskEditMyDoneAdapters,
): Promise<TaskEditMyDoneResult> => {
  const baseTaskId = get(input, 'baseTaskId')
  if (!baseTaskId) {
    return { skipped: true }
  }

  const myDone = get(input, 'myDone')
  try {
    await adapters.mutate({ taskId: baseTaskId, myDone })
    adapters.presentToast(get(MY_DONE_SUCCESS_TOAST, myDone ? 'marked' : 'cleared'))
    return { success: true }
  } catch (error) {
    adapters.presentAlert(MY_DONE_ALERT_TITLE, getMyDoneErrorMessage(error))
    return { error }
  }
}

const runTaskEditUnarchive = async (
  input: TaskEditUnarchiveInput,
  adapters: TaskEditUnarchiveAdapters,
): Promise<TaskEditUnarchiveResult> => {
  const plan = resolveUnarchivePlan(get(input, 'baseTaskId'), get(input, 'unarchiveScope'))
  if (plan.kind === 'skip') {
    return { skipped: true }
  }

  if (plan.kind === 'confirm-series') {
    const confirmed = await adapters.presentConfirm({
      title: get(plan, 'title'),
      body: get(plan, 'body'),
      buttons: get(plan, 'buttons'),
    })
    if (!confirmed) {
      return { skipped: true }
    }
  }

  try {
    await adapters.mutate(get(plan, 'args'))
    adapters.presentToast(get(plan, 'successToast'))
    adapters.onDismiss()
    return { success: true }
  } catch (error) {
    adapters.presentAlert(get(plan, 'alertTitle'), get(plan, 'errorFallback'))
    return { error }
  }
}

const skippedWrite = async (): Promise<{ skipped: true }> => ({ skipped: true })

const bindTaskEditNamedWrites = (
  facts: {
    baseTaskId: string | undefined
    occurrenceDueTime?: number
    deleteScope: TaskEditDeleteScope
    unarchiveScope: unknown
  },
  ports: TaskEditCtaAssemblePorts,
  isRecurrenceDirty: boolean,
) => {
  if (isRecurrenceDirty) {
    return {
      archive: skippedWrite,
      complete: skippedWrite,
      delete: skippedWrite,
      unarchive: skippedWrite,
      pause: skippedWrite,
      resume: skippedWrite,
      toggleMyDone: skippedWrite,
    }
  }

  const destructiveInput = assign(pick(facts, ['occurrenceDueTime', 'deleteScope']), {
    baseTaskId: get(facts, 'baseTaskId'),
  })
  const presentAlert = get(ports, ['present', 'alert'])
  const presentConfirm = get(ports, ['present', 'confirm'])
  const presentToast = get(ports, ['present', 'toast'])
  const onDismiss = get(ports, ['present', 'dismiss'])

  return {
    archive: () =>
      runTaskEditArchive(destructiveInput, {
        mutate: get(ports, 'mutateArchive'),
        presentAlert,
        onDismiss,
      }),
    complete: () =>
      runTaskEditComplete(destructiveInput, {
        mutate: get(ports, 'mutateComplete'),
        presentAlert,
        onDismiss,
      }),
    delete: () =>
      runTaskEditDelete(destructiveInput, {
        mutate: get(ports, 'mutateDelete'),
        presentConfirm,
        presentAlert,
        onDismiss,
      }),
    unarchive: () =>
      runTaskEditUnarchive(
        assign({ baseTaskId: get(facts, 'baseTaskId') }, { unarchiveScope: get(facts, 'unarchiveScope') }),
        {
          mutate: get(ports, 'mutateUnarchive'),
          presentConfirm,
          presentToast,
          presentAlert,
          onDismiss,
        },
      ),
    pause: () =>
      runTaskEditRecurrenceToggle(
        { taskId: get(facts, 'baseTaskId'), isPending: get(ports, 'isPausePending')() },
        { mutate: get(ports, 'mutatePause'), presentToast, presentAlert, onDismiss },
        PAUSE_COPY,
      ),
    resume: () =>
      runTaskEditRecurrenceToggle(
        { taskId: get(facts, 'baseTaskId'), isPending: get(ports, 'isResumePending')() },
        { mutate: get(ports, 'mutateReenable'), presentToast, presentAlert, onDismiss },
        RESUME_COPY,
      ),
    toggleMyDone: (myDone: boolean) =>
      runTaskEditMyDone(assign({ baseTaskId: get(facts, 'baseTaskId') }, { myDone }), {
        mutate: get(ports, 'mutateMyDone'),
        presentToast,
        presentAlert,
      }),
  }
}

export type TaskEditCtaOpenedTask = object | null

export type TaskEditCtaOpened = {
  task: TaskEditCtaOpenedTask
  shareState: TaskEditShareState
  unarchiveScope: unknown
}

export type TaskEditCtaInput = {
  taskId: string
  shareRole: TaskEditShareRole
  opened: TaskEditCtaOpened
  isRecurrenceDirty: boolean
}

export type TaskEditCtaPresent = {
  alert: (title: string, message: string) => void
  confirm: (confirm: TaskEditConfirm) => Promise<boolean>
  toast: (message: string) => void
  dismiss: () => void
}

export type TaskEditCtaPorts = {
  mutateArchive: (args: DestructiveScopeMutationArgs) => Promise<unknown>
  mutateComplete: (args: DestructiveScopeMutationArgs) => Promise<unknown>
  mutateDelete: (args: DestructiveScopeMutationArgs) => Promise<unknown>
  mutateUnarchive: (args: UnarchiveMutationArgs) => Promise<unknown>
  mutatePause: (args: { taskId: string }) => Promise<void>
  mutateReenable: (args: { taskId: string }) => Promise<void>
  mutateMyDone: (args: TaskEditMyDoneMutationArgs) => Promise<unknown>
  present: TaskEditCtaPresent
}

type TaskEditCtaAssemblePorts = TaskEditCtaPorts & {
  isPausePending: () => boolean
  isResumePending: () => boolean
}

export type TaskEditCtaPending = {
  isPausePending: boolean
  isResumePending: boolean
  isMyDonePending: boolean
}

export type TaskEditCtaAssemble = {
  flags: TaskEditCtaFlags
  renderPlan: TaskEditChromeRenderPlan
  myDone: boolean
  archive: () => Promise<TaskEditDestructiveResult>
  complete: () => Promise<TaskEditDestructiveResult>
  delete: () => Promise<TaskEditDestructiveResult>
  unarchive: () => Promise<TaskEditUnarchiveResult>
  pause: () => Promise<TaskEditPauseResult>
  resume: () => Promise<TaskEditPauseResult>
  toggleMyDone: (myDone: boolean) => Promise<TaskEditMyDoneResult>
}

export type TaskEditCta = TaskEditCtaAssemble & TaskEditCtaPending

export type TaskEditCtaFactory = {
  assemble: (input: TaskEditCtaInput) => TaskEditCta
  getPending: () => TaskEditCtaPending
  subscribe: (onPendingChange: () => void) => () => void
}

type TaskEditCtaFlagFacts = {
  shareRole: TaskEditShareRole
  isRecurrenceActive?: boolean
  hasSeriesTracking?: boolean
  isFutureSlot?: boolean
  taskStatus?: TaskStatus | null
  isGoogleTask?: boolean
  hasUnarchiveScope?: boolean
  myDoneCount?: number
  totalDelegateCount?: number
  membershipTeamId?: string | null
  isRecurrenceDirty?: boolean
  allowClearRecurrence?: boolean
}

const shouldShowOwnerOnlyEditChrome = (shareRole: TaskEditShareRole): boolean =>
  get(shareRole, 'isShareChromeAvailable') === true && get(shareRole, 'isDelegate') !== true

export type DateLockedAlert = {
  title: string
  body: string
}

export type TaskEditCtaFlags = {
  showComplete: boolean
  showArchive: boolean
  showUnarchive: boolean
  showEnd: boolean
  showResume: boolean
  showDelete: boolean
  showMyDone: boolean
  showPlaceOnList: boolean
  showOwnerOnlyEditChrome: boolean
  showTeamSelector: boolean
  headerDelegateLabel: string | null
  headerDelegateCounts: { marked: number; total: number } | null
  headerTrailing: 'save' | 'share' | 'empty'
  showRecurrenceSave: boolean
  showRecurrenceDiscard: boolean
  isGoogleTask: boolean
  canEditDateTime: boolean
  dateLockedAlert: DateLockedAlert | null
  googleSyncBanner: string | null
  allowClearRecurrence: boolean
}

const resolveTaskEditCtaFlags = (facts: TaskEditCtaFlagFacts): TaskEditCtaFlags => {
  const shareRole = facts.shareRole
  const isOwner = get(shareRole, 'isOwner') === true
  const isDelegate = get(shareRole, 'isDelegate') === true
  const isShareStatePending = get(shareRole, 'isShareStatePending') === true
  const isRecurrenceDirty = get(facts, 'isRecurrenceDirty') === true
  const isRecurrenceActive = get(facts, 'isRecurrenceActive') !== false
  const hasSeriesTracking = get(facts, 'hasSeriesTracking') === true
  const isGoogleTask = get(facts, 'isGoogleTask') === true
  const hasUnarchiveScope = get(facts, 'hasUnarchiveScope') === true
  const openedRowStatus = get(facts, 'taskStatus')
  const myDoneCount = get(facts, 'myDoneCount', 0)
  const totalDelegateCount = get(facts, 'totalDelegateCount', 0)
  const membershipTeamId = get(facts, 'membershipTeamId')

  const canShowOwnerActions = isOwner && !isShareStatePending
  const canShowOutcomeCtas = canShowOwnerActions && !isRecurrenceDirty
  const allowClearRecurrence = get(facts, 'allowClearRecurrence') !== false
  const hasSeriesRrule = allowClearRecurrence === false

  const showComplete =
    canShowOutcomeCtas && openedRowStatus === TaskStatus.active && get(facts, 'isFutureSlot') !== true
  const showArchive =
    canShowOutcomeCtas && (openedRowStatus === TaskStatus.active || openedRowStatus === TaskStatus.completed)
  const showEnd = canShowOutcomeCtas && hasSeriesRrule && isRecurrenceActive && !isGoogleTask
  const showResume =
    canShowOutcomeCtas &&
    hasSeriesRrule &&
    !isRecurrenceActive &&
    hasSeriesTracking &&
    !isGoogleTask &&
    openedRowStatus === TaskStatus.active
  const showUnarchive =
    canShowOutcomeCtas && openedRowStatus === TaskStatus.archived && !isGoogleTask && hasUnarchiveScope

  const headerDelegateLabel =
    canShowOwnerActions && totalDelegateCount >= 1 ? `Edit task · ${myDoneCount}/${totalDelegateCount}` : null
  const headerDelegateCounts =
    canShowOwnerActions && totalDelegateCount >= 1 ? { marked: myDoneCount, total: totalDelegateCount } : null

  const headerTrailing: TaskEditCtaFlags['headerTrailing'] = isRecurrenceDirty
    ? 'save'
    : canShowOwnerActions && !isGoogleTask
      ? 'share'
      : 'empty'

  const dateLockedAlert: DateLockedAlert | null = isGoogleTask
    ? { title: 'Date locked', body: 'This task is synced from Google Calendar.' }
    : null
  const googleSyncBanner = isGoogleTask
    ? 'This event is synced from Google Calendar. Some fields can only be edited in Google Calendar.'
    : null

  return {
    showComplete,
    showArchive,
    showUnarchive,
    showEnd,
    showResume,
    showDelete: canShowOwnerActions && !isRecurrenceDirty && !isGoogleTask,
    showMyDone: isDelegate,
    showPlaceOnList: isDelegate && membershipTeamId == null,
    showOwnerOnlyEditChrome: shouldShowOwnerOnlyEditChrome(shareRole),
    showTeamSelector: canShowOwnerActions,
    headerDelegateLabel,
    headerDelegateCounts,
    headerTrailing,
    showRecurrenceSave: isRecurrenceDirty,
    showRecurrenceDiscard: isRecurrenceDirty,
    isGoogleTask,
    canEditDateTime: !isGoogleTask,
    dateLockedAlert,
    googleSyncBanner,
    allowClearRecurrence,
  }
}

// Mirrors the server: a slot on a running Series deletes that occurrence, any other delete on a Series deletes all of it.
const taskEditDeleteScope = (
  recurrence: { isActive?: boolean } | null | undefined,
  slot: number | undefined,
): TaskEditDeleteScope => {
  if (isNil(recurrence)) return 'task'
  return typeof slot === 'number' && recurrence.isActive !== false ? 'occurrence' : 'series'
}

export const assembleTaskEditCta = (input: TaskEditCtaInput, ports: TaskEditCtaAssemblePorts): TaskEditCtaAssemble => {
  const opened = get(input, 'opened')
  const task = get(opened, 'task')
  const shareState = get(opened, 'shareState')
  const unarchiveScope = get(opened, 'unarchiveScope')
  const writeArgs = occurrenceWriteArgs(get(input, 'taskId') ?? '')
  const namedWrites = bindTaskEditNamedWrites(
    assign({
      baseTaskId: get(writeArgs, 'baseTaskId'),
      occurrenceDueTime: get(writeArgs, 'slot'),
      deleteScope: taskEditDeleteScope(get(task, 'recurrence'), get(writeArgs, 'slot')),
      unarchiveScope,
    }),
    ports,
    get(input, 'isRecurrenceDirty') === true,
  )

  const flags = resolveTaskEditCtaFlags(
    assign(pick(input, ['shareRole', 'isRecurrenceDirty']), {
      isRecurrenceActive: get(task, ['recurrence', 'isActive']) !== false,
      hasSeriesTracking: hasTracking(get(task, 'tracking')),
      isFutureSlot: !isNil(task) && isFutureSlot(task, Date.now()),
      taskStatus: get(task, 'status'),
      isGoogleTask: isGoogleLockedTask(isNil(task) ? undefined : { externalSource: get(task, 'externalSource') }),
      hasUnarchiveScope: !isNil(unarchiveScope),
      myDoneCount: get(shareState, 'myDoneCount', 0),
      totalDelegateCount: get(shareState, 'totalDelegateCount', 0),
      membershipTeamId: get(shareState, ['myMembership', 'teamId']),
      allowClearRecurrence: !get(task, ['recurrence', 'rrule']),
    }),
  )

  return assign(
    {
      flags,
      renderPlan: assembleTaskEditChromeRenderPlan(
        assign({}, flags, { hasBaseTaskId: Boolean(get(writeArgs, 'baseTaskId')) }),
      ),
      myDone: get(shareState, ['myMembership', 'myDoneAt']) !== undefined,
    },
    namedWrites,
  )
}

const EMPTY_PENDING: TaskEditCtaPending = {
  isPausePending: false,
  isResumePending: false,
  isMyDonePending: false,
}

export const createTaskEditCta = (ports: TaskEditCtaPorts): TaskEditCtaFactory => {
  const pending = assign({}, EMPTY_PENDING)
  let snapshot = assign({}, pending)
  let listeners: Array<() => void> = []

  const notifyPendingChange = () => {
    snapshot = assign({}, pending)
    map(listeners, (onPendingChange) => onPendingChange())
  }

  const setPending = (flag: keyof TaskEditCtaPending, value: boolean) => {
    if (get(pending, flag) === value) {
      return
    }
    assign(pending, { [flag]: value })
    notifyPendingChange()
  }

  const wrapMutate =
    <TArgs, TResult>(mutate: (args: TArgs) => Promise<TResult>, flag: keyof TaskEditCtaPending) =>
    async (args: TArgs): Promise<TResult> => {
      setPending(flag, true)
      try {
        return await mutate(args)
      } finally {
        setPending(flag, false)
      }
    }

  const assemblePorts: TaskEditCtaAssemblePorts = assign({}, ports, {
    mutatePause: wrapMutate(get(ports, 'mutatePause'), 'isPausePending'),
    mutateReenable: wrapMutate(get(ports, 'mutateReenable'), 'isResumePending'),
    mutateMyDone: wrapMutate(get(ports, 'mutateMyDone'), 'isMyDonePending'),
    isPausePending: () => get(pending, 'isPausePending'),
    isResumePending: () => get(pending, 'isResumePending'),
  })

  return {
    assemble: (input) => assign(assembleTaskEditCta(input, assemblePorts), assign({}, snapshot)),
    getPending: () => snapshot,
    subscribe: (onPendingChange) => {
      listeners = [...listeners, onPendingChange]
      return () => {
        listeners = filter(listeners, (listener) => listener !== onPendingChange)
      }
    },
  }
}
