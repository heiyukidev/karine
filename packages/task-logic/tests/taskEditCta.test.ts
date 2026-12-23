import { describe, expect, it, vi } from 'vitest'
import { assign, find, get, has, includes, map, pick } from 'lodash'
import { ExternalTaskSourceKind, TaskStatus } from '@karine/types'
import { occurrenceId } from '@karine/types/series'
import {
  assembleTaskEditCta,
  createTaskEditCta,
  createTaskEditPage,
  isGoogleLockedTask,
  type DateLockedAlert,
  type ShareStateQueryStatus,
  type TaskEditChromeGroup,
  type TaskEditCtaFlags,
  type TaskEditCtaInput,
  type TaskEditCtaOpened,
  type TaskEditCtaPorts,
  type TaskEditCtaPresent,
  type TaskEditShareRole,
  type TaskEditShareState,
} from '../edit'
import type { TaskEditPersistPorts } from '../persist'

const TASK_ID = 'task_1'
const OCCURRENCE = 1_704_067_200_000
const VIRTUAL_OCCURRENCE_ID = occurrenceId({
  kind: 'virtual',
  seriesRootId: TASK_ID,
  slot: OCCURRENCE,
})
const VIRTUAL_OCCURRENCE_ZERO_ID = occurrenceId({
  kind: 'virtual',
  seriesRootId: TASK_ID,
  slot: 0,
})

const DAILY = { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true }
const TRACKED = { trackingIntervals: [{ startAt: 1 }] }

const ownerRole: TaskEditShareRole = {
  isOwner: true,
  isDelegate: false,
  isShareChromeAvailable: true,
  isShareStatePending: false,
}

const ownerShareState = {
  isOwner: true,
  canDelegateEdit: false,
  myDoneCount: 0,
  totalDelegateCount: 0,
  myMembership: { teamId: 'team_1' },
}

const delegateShareState = {
  isOwner: false,
  canDelegateEdit: true,
  myDoneCount: 0,
  totalDelegateCount: 1,
  myMembership: { teamId: 'team_1' },
}

const outcomeFlags = (flags: TaskEditCtaFlags) =>
  pick(flags, ['showComplete', 'showArchive', 'showUnarchive', 'showEnd'])

const ownerFlags = (flags: TaskEditCtaFlags) =>
  pick(flags, ['showDelete', 'showTeamSelector', 'showOwnerOnlyEditChrome'])

const persistPorts = (): TaskEditPersistPorts => ({
  mutate: vi.fn(async () => null),
  createSchedule: () => ({
    trigger: () => undefined,
    cancel: () => undefined,
  }),
})

const assembleEditPage = (
  overrides: Partial<{
    shareStateStatus: ShareStateQueryStatus
    shareState: TaskEditShareState
    task: object | null
    currentUserId: string | null
    unarchiveScope: unknown
    taskId: string
  }> = {},
) => {
  const page = createTaskEditPage({
    persist: persistPorts(),
    cta: {
      mutateArchive: vi.fn(async () => undefined),
      mutateComplete: vi.fn(async () => undefined),
      mutateDelete: vi.fn(async () => undefined),
      mutateUnarchive: vi.fn(async () => undefined),
      mutatePause: vi.fn(async () => undefined),
      mutateReenable: vi.fn(async () => undefined),
      mutateMyDone: vi.fn(async () => undefined),
      present: {
        alert: vi.fn(),
        confirm: vi.fn(async () => true),
        toast: vi.fn(),
        dismiss: vi.fn(),
      },
    },
  })
  const task = has(overrides, 'task') ? get(overrides, 'task') : { ownerId: 'user_owner' }
  return page.assemble({
    formRow: task,
    seriesHead: task,
    shareQuery: {
      shareState: has(overrides, 'shareState') ? get(overrides, 'shareState') : ownerShareState,
      status: get(overrides, 'shareStateStatus') ?? 'success',
    },
    currentUserId: has(overrides, 'currentUserId') ? get(overrides, 'currentUserId') : 'user_owner',
    unarchiveScope: get(overrides, 'unarchiveScope'),
    taskId: get(overrides, 'taskId') ?? TASK_ID,
  })
}

const defaultOpened = (): TaskEditCtaOpened => ({
  task: null,
  shareState: ownerShareState,
  unarchiveScope: undefined,
})

const ownerActionInput = (overrides: Partial<TaskEditCtaInput> = {}): TaskEditCtaInput =>
  assign(
    {},
    {
      taskId: TASK_ID,
      shareRole: ownerRole,
      opened: defaultOpened(),
      isRecurrenceDirty: false,
    } satisfies TaskEditCtaInput,
    overrides,
    {
      opened: assign({}, defaultOpened(), get(overrides, 'opened')),
    },
  )

type AssembleTestPorts = TaskEditCtaPorts & {
  isPausePending: () => boolean
  isResumePending: () => boolean
}

type AssembleTestPortOverrides = Omit<Partial<AssembleTestPorts>, 'present'> & {
  present?: Partial<TaskEditCtaPresent>
}

const fakePorts = (overrides: AssembleTestPortOverrides = {}): AssembleTestPorts => {
  const present = assign(
    {
      alert: vi.fn(),
      confirm: vi.fn(async () => true),
      toast: vi.fn(),
      dismiss: vi.fn(),
    } satisfies TaskEditCtaPresent,
    get(overrides, 'present'),
  )
  return assign(
    {
      mutateArchive: vi.fn(async () => undefined),
      mutateComplete: vi.fn(async () => undefined),
      mutateDelete: vi.fn(async () => undefined),
      mutateUnarchive: vi.fn(async () => undefined),
      mutatePause: vi.fn(async () => undefined),
      mutateReenable: vi.fn(async () => undefined),
      mutateMyDone: vi.fn(async () => undefined),
      present,
      isPausePending: () => false,
      isResumePending: () => false,
    } satisfies AssembleTestPorts,
    overrides,
    { present },
  )
}

const assembleOwnerCta = (
  inputOverrides: Partial<TaskEditCtaInput> = {},
  portOverrides: AssembleTestPortOverrides = {},
) => {
  const ports = fakePorts(portOverrides)
  return { assembled: assembleTaskEditCta(ownerActionInput(inputOverrides), ports), ports }
}

const MUTATE_KEYS = [
  'mutateArchive',
  'mutateComplete',
  'mutateDelete',
  'mutateUnarchive',
  'mutatePause',
  'mutateMyDone',
] as const

describe('assembleTaskEditCta', () => {
  it('hides outcome CTAs and refuses named writes from one Recurrence-dirty fact', async () => {
    const { assembled, ports } = assembleOwnerCta({
      opened: {
        task: { status: 'active', recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true } },
        unarchiveScope: { scope: 'single' },
      },
      isRecurrenceDirty: true,
    })

    expect(outcomeFlags(assembled.flags)).toEqual({
      showComplete: false,
      showArchive: false,
      showUnarchive: false,
      showEnd: false,
    })
    expect(assembled.flags.showDelete).toBe(false)
    expect(assembled.flags.headerTrailing).toBe('save')
    expect(assembled.flags.showRecurrenceDiscard).toBe(true)
    expect(assembled.flags.showRecurrenceSave).toBe(true)

    const results = await Promise.all(
      map(
        [
          assembled.archive,
          assembled.complete,
          assembled.delete,
          assembled.unarchive,
          assembled.pause,
          () => assembled.toggleMyDone(true),
        ],
        (run) => run(),
      ),
    )

    expect(results).toEqual([
      { skipped: true },
      { skipped: true },
      { skipped: true },
      { skipped: true },
      { skipped: true },
      { skipped: true },
    ])
    map(MUTATE_KEYS, (key) => {
      expect(get(ports, key)).not.toHaveBeenCalled()
    })
    expect(ports.present.confirm).not.toHaveBeenCalled()
  })

  it('delegates archive mutate with the Task id when Recurrence edit is clean', async () => {
    const { assembled, ports } = assembleOwnerCta({
      opened: { task: { status: 'active' } },
      isRecurrenceDirty: false,
    })
    const result = await assembled.archive()

    expect(ports.mutateArchive).toHaveBeenCalledWith({ taskId: TASK_ID })
    expect(ports.present.dismiss).toHaveBeenCalledTimes(1)
    expect(ports.present.alert).not.toHaveBeenCalled()
    expect(result).toEqual({ success: true })
  })

  it('skips Archive, Complete, delete, and My Done when the Task id is missing', async () => {
    const { assembled, ports } = assembleOwnerCta({ taskId: '' })

    const results = await Promise.all(
      map([assembled.archive, assembled.complete, assembled.delete, () => assembled.toggleMyDone(true)], (run) =>
        run(),
      ),
    )

    expect(results).toEqual([{ skipped: true }, { skipped: true }, { skipped: true }, { skipped: true }])
    map(['mutateArchive', 'mutateComplete', 'mutateDelete', 'mutateMyDone'], (key) => {
      expect(get(ports, key)).not.toHaveBeenCalled()
    })
    expect(ports.present.confirm).not.toHaveBeenCalled()
    expect(ports.present.dismiss).not.toHaveBeenCalled()
    expect(ports.present.alert).not.toHaveBeenCalled()
  })

  it('archives with occurrenceDueTime 0 then dismisses', async () => {
    const { assembled, ports } = assembleOwnerCta({ taskId: VIRTUAL_OCCURRENCE_ZERO_ID })
    const result = await assembled.archive()

    expect(ports.mutateArchive).toHaveBeenCalledWith({ taskId: TASK_ID, occurrenceDueTime: 0 })
    expect(ports.present.dismiss).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ success: true })
  })

  it('completes a Virtual occurrence then dismisses', async () => {
    const { assembled, ports } = assembleOwnerCta({ taskId: VIRTUAL_OCCURRENCE_ID })
    const result = await assembled.complete()

    expect(ports.mutateComplete).toHaveBeenCalledWith({ taskId: TASK_ID, occurrenceDueTime: OCCURRENCE })
    expect(ports.present.dismiss).toHaveBeenCalledTimes(1)
    expect(ports.present.alert).not.toHaveBeenCalled()
    expect(result).toEqual({ success: true })
  })

  it('presents Alert and does not dismiss when archive mutate throws', async () => {
    const error = new Error('boom')
    const { assembled, ports } = assembleOwnerCta(
      {},
      {
        mutateArchive: vi.fn(async () => {
          throw error
        }),
      },
    )
    const result = await assembled.archive()

    expect(ports.present.alert).toHaveBeenCalledWith('Error', 'Something went wrong. Please try again.')
    expect(ports.present.dismiss).not.toHaveBeenCalled()
    expect(result).toEqual({ error })
  })

  it('presents confirm before delete mutate and skips mutate when declined', async () => {
    const accepted = assembleOwnerCta()
    const declined = assembleOwnerCta({}, { present: { confirm: vi.fn(async () => false) } })

    const acceptedResult = await accepted.assembled.delete()
    const declinedResult = await declined.assembled.delete()

    expect(accepted.ports.present.confirm).toHaveBeenCalledTimes(1)
    expect(get(accepted.ports.present.confirm, ['mock', 'calls', '0', '0'])).toEqual({
      title: 'Delete task',
      body: 'Are you sure you want to delete this task?',
      buttons: [
        { text: 'Cancel', style: 'cancel', role: 'cancel' },
        { text: 'Delete', style: 'destructive', role: 'confirm' },
      ],
    })
    expect(accepted.ports.mutateDelete).toHaveBeenCalledWith({ taskId: TASK_ID })
    expect(accepted.ports.present.dismiss).toHaveBeenCalledTimes(1)
    expect(acceptedResult).toEqual({ success: true })

    expect(declined.ports.present.confirm).toHaveBeenCalledTimes(1)
    expect(declined.ports.mutateDelete).not.toHaveBeenCalled()
    expect(declined.ports.present.dismiss).not.toHaveBeenCalled()
    expect(declined.ports.present.alert).not.toHaveBeenCalled()
    expect(declinedResult).toEqual({ skipped: true })
  })

  it('names what a delete removes on a Series: one occurrence from a slot, the whole Series from its own Task', async () => {
    const confirmOf = async (inputOverrides: Partial<TaskEditCtaInput>) => {
      const { assembled, ports } = assembleOwnerCta(inputOverrides)
      await assembled.delete()
      return pick(get(ports.present.confirm, ['mock', 'calls', '0', '0']), ['title', 'body'])
    }
    const series = { task: { status: 'active', recurrence: DAILY } }

    expect(await confirmOf({ taskId: VIRTUAL_OCCURRENCE_ID, opened: series })).toEqual({
      title: 'Delete this occurrence',
      body: 'Only this occurrence is deleted. The rest of the Series stays.',
    })
    expect(await confirmOf({ opened: series })).toEqual({
      title: 'Delete Series',
      body: 'Every occurrence of this Series is deleted.',
    })
    expect(
      await confirmOf({
        taskId: VIRTUAL_OCCURRENCE_ID,
        opened: { task: { status: 'active', recurrence: { ...DAILY, isActive: false } } },
      }),
    ).toMatchObject({ title: 'Delete Series' })
  })

  it('skips Unarchive when the Task id or unarchive scope is missing', async () => {
    const missingId = assembleOwnerCta({ taskId: '', opened: { unarchiveScope: { scope: 'series' } } })
    const missingScope = assembleOwnerCta({ opened: { unarchiveScope: undefined } })

    const results = await Promise.all([missingId.assembled.unarchive(), missingScope.assembled.unarchive()])

    expect(results).toEqual([{ skipped: true }, { skipped: true }])
    expect(missingId.ports.mutateUnarchive).not.toHaveBeenCalled()
    expect(missingScope.ports.mutateUnarchive).not.toHaveBeenCalled()
    expect(missingId.ports.present.confirm).not.toHaveBeenCalled()
    expect(missingScope.ports.present.confirm).not.toHaveBeenCalled()
  })

  it('confirms series Unarchive, runs single Unarchive direct, and skips mutate when series confirm is declined', async () => {
    const series = assembleOwnerCta({ opened: { unarchiveScope: { scope: 'series' } } })
    const declined = assembleOwnerCta(
      { opened: { unarchiveScope: { scope: 'series' } } },
      { present: { confirm: vi.fn(async () => false) } },
    )
    const direct = assembleOwnerCta({ opened: { unarchiveScope: { scope: 'single' } } })

    const seriesResult = await series.assembled.unarchive()
    const declinedResult = await declined.assembled.unarchive()
    const directResult = await direct.assembled.unarchive()

    expect(series.ports.present.confirm).toHaveBeenCalledTimes(1)
    expect(get(series.ports.present.confirm, ['mock', 'calls', '0', '0'])).toEqual({
      title: 'Restore series',
      body: 'Restore the entire recurring series? This will unarchive every archived occurrence in the series.',
      buttons: [
        { text: 'Cancel', style: 'cancel', role: 'cancel' },
        { text: 'Restore', role: 'confirm' },
      ],
    })
    expect(series.ports.mutateUnarchive).toHaveBeenCalledWith({ taskId: TASK_ID })
    expect(series.ports.present.toast).toHaveBeenCalledWith('Task unarchived successfully')
    expect(series.ports.present.dismiss).toHaveBeenCalledTimes(1)
    expect(seriesResult).toEqual({ success: true })

    expect(declined.ports.present.confirm).toHaveBeenCalledTimes(1)
    expect(declined.ports.mutateUnarchive).not.toHaveBeenCalled()
    expect(declined.ports.present.toast).not.toHaveBeenCalled()
    expect(declinedResult).toEqual({ skipped: true })

    expect(direct.ports.present.confirm).not.toHaveBeenCalled()
    expect(direct.ports.mutateUnarchive).toHaveBeenCalledWith({ taskId: TASK_ID })
    expect(direct.ports.present.toast).toHaveBeenCalledWith('Task unarchived successfully')
    expect(directResult).toEqual({ success: true })
  })

  it('toasts My Done marked and cleared, and presents Alert on mutate error', async () => {
    const marked = assembleOwnerCta()
    const cleared = assembleOwnerCta()
    const error = new Error('share state conflict')
    const errorCase = assembleOwnerCta(
      {},
      {
        mutateMyDone: vi.fn(async () => {
          throw error
        }),
      },
    )
    const fallback = assembleOwnerCta(
      {},
      {
        mutateMyDone: vi.fn(async () => {
          throw 'nope'
        }),
      },
    )

    const markedResult = await marked.assembled.toggleMyDone(true)
    const clearedResult = await cleared.assembled.toggleMyDone(false)
    const errorResult = await errorCase.assembled.toggleMyDone(true)
    const fallbackResult = await fallback.assembled.toggleMyDone(false)

    expect(marked.ports.mutateMyDone).toHaveBeenCalledWith({ taskId: TASK_ID, myDone: true })
    expect(marked.ports.present.toast).toHaveBeenCalledWith('Marked as My Done')
    expect(markedResult).toEqual({ success: true })

    expect(cleared.ports.mutateMyDone).toHaveBeenCalledWith({ taskId: TASK_ID, myDone: false })
    expect(cleared.ports.present.toast).toHaveBeenCalledWith('My Done cleared')
    expect(clearedResult).toEqual({ success: true })

    expect(errorCase.ports.present.alert).toHaveBeenCalledWith('Error', 'share state conflict')
    expect(errorCase.ports.present.toast).not.toHaveBeenCalled()
    expect(errorResult).toEqual({ error })

    expect(fallback.ports.present.alert).toHaveBeenCalledWith('Error', 'Unable to update My Done.')
    expect(fallbackResult).toEqual({ error: 'nope' })
  })

  it('offers no Complete on a tracked Slot whose window has not started', () => {
    const { assembled } = assembleOwnerCta({
      opened: {
        task: {
          status: 'active',
          dueTime: Date.now() + 3 * 86_400_000,
          tracking: { trackingIntervals: [{ startAt: OCCURRENCE }] },
          recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC' },
        },
      },
    })

    expect(assembled.flags.showComplete).toBe(false)
    expect(assembled.flags.showArchive).toBe(true)
  })

  it('keeps outcome CTAs when Recurrence edit is clean', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { status: 'active' } },
      isRecurrenceDirty: false,
    })

    expect(assembled.flags.showComplete).toBe(true)
    expect(assembled.flags.showArchive).toBe(true)
    expect(assembled.flags.showDelete).toBe(true)
    expect(assembled.flags.headerTrailing).toBe('share')
    expect(assembled.flags.showRecurrenceSave).toBe(false)
    expect(assembled.flags.showRecurrenceDiscard).toBe(false)
  })

  it('puts Recurrence edit save in the header trailing slot when Recurrence-dirty', () => {
    const { assembled } = assembleOwnerCta({ isRecurrenceDirty: true })

    expect(assembled.flags.headerTrailing).toBe('save')
    expect(assembled.flags.showRecurrenceDiscard).toBe(true)
  })

  it('puts Share in the header trailing slot for a clean owner', () => {
    const { assembled } = assembleOwnerCta()

    expect(assembled.flags.headerTrailing).toBe('share')
    expect(assembled.flags.showRecurrenceDiscard).toBe(false)
  })

  it('leaves the header trailing empty for a Google owner when Recurrence is clean', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { externalSource: { kind: ExternalTaskSourceKind.GoogleEvent } } },
    })

    expect(assembled.flags.headerTrailing).toBe('empty')
  })

  it('puts Recurrence edit save in the header trailing slot for a Google owner when Recurrence-dirty', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { externalSource: { kind: ExternalTaskSourceKind.GoogleEvent } } },
      isRecurrenceDirty: true,
    })

    expect(assembled.flags.headerTrailing).toBe('save')
  })

  it('leaves the header trailing slot empty while share is pending or for a non-owner', () => {
    const pending = assembleEditPage({
      shareStateStatus: 'pending',
      shareState: null,
    })
    const nonOwner = assembleEditPage({
      shareState: delegateShareState,
      currentUserId: 'user_delegate',
    })

    expect(get(pending, ['cta', 'flags', 'headerTrailing'])).toBe('empty')
    expect(get(nonOwner, ['cta', 'flags', 'headerTrailing'])).toBe('empty')
  })

  it('lets the page assemble Share without Recurrence-dirty while CTA dirty occupies the header with Save', () => {
    const { showShare } = assembleEditPage()
    const { assembled } = assembleOwnerCta({ isRecurrenceDirty: true })

    expect(showShare).toBe(true)
    expect(assembled.flags.headerTrailing).toBe('save')
  })

  it('hides Share and locks Date and Delete from one Google-lock owner row', () => {
    const googleTask = { ownerId: 'user_owner', externalSource: { kind: ExternalTaskSourceKind.GoogleEvent } }
    const view = assembleEditPage({ task: googleTask })

    expect(get(view, 'showShare')).toBe(false)
    expect(get(view, ['cta', 'flags', 'isGoogleTask'])).toBe(true)
    expect(get(view, ['cta', 'flags', 'canEditDateTime'])).toBe(false)
    expect(get(view, ['cta', 'flags', 'showDelete'])).toBe(false)
  })

  it('assembles owner chrome from share role without habit extras', () => {
    const view = assembleEditPage()

    expect(ownerFlags(get(view, ['cta', 'flags']))).toEqual({
      showDelete: true,
      showTeamSelector: true,
      showOwnerOnlyEditChrome: true,
    })
    expect(get(view, ['cta', 'flags', 'showComplete'])).toBe(false)
    expect(get(view, ['cta', 'flags', 'showArchive'])).toBe(false)
    expect(get(view, ['cta', 'flags', 'headerDelegateLabel'])).toBeNull()
  })

  it('locks Date, hides Delete, and does not skip writes for a Google task', () => {
    const { assembled } = assembleOwnerCta({
      opened: {
        task: { status: 'archived', externalSource: { kind: ExternalTaskSourceKind.GoogleEvent } },
        unarchiveScope: {},
      },
    })

    expect(assembled.flags.isGoogleTask).toBe(true)
    expect(assembled.flags.canEditDateTime).toBe(false)
    expect(assembled.flags.dateLockedAlert).toEqual({
      title: 'Date locked',
      body: 'This task is synced from Google Calendar.',
    } satisfies DateLockedAlert)
    expect(assembled.flags.googleSyncBanner).toBe(
      'This event is synced from Google Calendar. Some fields can only be edited in Google Calendar.',
    )
    expect(assembled.flags.showDelete).toBe(false)
    expect(assembled.flags.showUnarchive).toBe(false)
    expect(assembled.flags.headerTrailing).toBe('empty')
  })

  it('hides outcome CTAs when a Google task is Recurrence-dirty', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { status: 'active', externalSource: { kind: ExternalTaskSourceKind.GoogleEvent } } },
      isRecurrenceDirty: true,
    })

    expect(assembled.flags.canEditDateTime).toBe(false)
    expect(assembled.flags.showDelete).toBe(false)
    expect(outcomeFlags(assembled.flags)).toEqual({
      showComplete: false,
      showArchive: false,
      showUnarchive: false,
      showEnd: false,
    })
  })

  it('does not Google-lock from leftover googleEvent.eventId when External Task Source is absent', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { status: 'active', googleEvent: { eventId: 'evt_1' } } },
    })

    expect(assembled.flags.isGoogleTask).toBe(false)
    expect(assembled.flags.canEditDateTime).toBe(true)
    expect(assembled.flags.dateLockedAlert).toBeNull()
    expect(assembled.flags.showDelete).toBe(true)
    expect(isGoogleLockedTask(assign({}, { googleEvent: { eventId: 'evt_1' } }))).toBe(false)
  })

  it('keeps Date editable, Delete visible, and no Google-lock copy for a non-Google owner active task', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { status: 'active' } },
    })

    expect(assembled.flags.isGoogleTask).toBe(false)
    expect(assembled.flags.canEditDateTime).toBe(true)
    expect(assembled.flags.dateLockedAlert).toBeNull()
    expect(assembled.flags.googleSyncBanner).toBeNull()
    expect(assembled.flags.showDelete).toBe(true)
  })

  it('requires unarchive scope for Unarchive on an archived Task', () => {
    const withScope = assembleOwnerCta({
      opened: { task: { status: 'archived' }, unarchiveScope: {} },
    })
    const withoutScope = assembleOwnerCta({
      opened: { task: { status: 'archived' } },
    })

    expect(withScope.assembled.flags.showUnarchive).toBe(true)
    expect(withScope.assembled.flags.showComplete).toBe(false)
    expect(withoutScope.assembled.flags.showUnarchive).toBe(false)
  })

  it('shows Archive for completed owner tasks and hides Complete', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { status: 'completed' } },
    })

    expect(assembled.flags.showComplete).toBe(false)
    expect(assembled.flags.showArchive).toBe(true)
  })

  it('shows End on a live Series and hides it once the Series is paused', () => {
    const live = assembleOwnerCta({
      opened: { task: { status: 'active', recurrence: DAILY } },
    })
    const ended = assembleOwnerCta({
      opened: { task: { status: 'active', recurrence: assign({}, DAILY, { isActive: false }), tracking: TRACKED } },
    })
    const google = assembleOwnerCta({
      opened: {
        task: { status: 'active', recurrence: DAILY, externalSource: { kind: ExternalTaskSourceKind.GoogleEvent } },
      },
    })

    expect(live.assembled.flags.showEnd).toBe(true)
    expect(ended.assembled.flags.showEnd).toBe(false)
    expect(google.assembled.flags.showEnd).toBe(false)
    expect(
      find(get(find(get(live.assembled, ['renderPlan', 'groups']), { id: 'fields' }), 'rows'), {
        kind: 'dueChip',
      }),
    ).toEqual({ kind: 'dueChip', showEnd: true, showResume: false })
    expect(
      find(get(find(get(ended.assembled, ['renderPlan', 'groups']), { id: 'fields' }), 'rows'), {
        kind: 'dueChip',
      }),
    ).toEqual({ kind: 'dueChip', showEnd: false, showResume: true })
    expect(find(get(live.assembled, ['renderPlan', 'groups']), { id: 'toolbar' })).toEqual(
      expect.objectContaining({
        rows: expect.not.arrayContaining([{ kind: 'end' }]),
      }),
    )
    const overflowItems = get(
      find(get(find(get(live.assembled, ['renderPlan', 'groups']), { id: 'chips' }), 'rows'), {
        kind: 'overflowChip',
      }),
      'items',
    )
    expect(includes(overflowItems, 'end')).toBe(true)
    expect(includes(overflowItems, 'resume')).toBe(false)
  })

  it('shows Resume on a tracked paused Series and hides it for Google, archived, completed, or never-tracked Series', () => {
    const paused = assign({}, DAILY, { isActive: false })
    const ended = assembleOwnerCta({ opened: { task: { status: 'active', recurrence: paused, tracking: TRACKED } } })
    const google = assembleOwnerCta({
      opened: {
        task: {
          status: 'active',
          recurrence: paused,
          tracking: TRACKED,
          externalSource: { kind: ExternalTaskSourceKind.GoogleEvent },
        },
      },
    })
    const archived = assembleOwnerCta({
      opened: {
        task: { status: TaskStatus.archived, recurrence: paused, tracking: TRACKED },
        unarchiveScope: 'series',
      },
    })
    const untracked = assembleOwnerCta({ opened: { task: { status: 'active', recurrence: paused } } })
    const completed = assembleOwnerCta({
      opened: { task: { status: TaskStatus.completed, recurrence: paused, tracking: TRACKED } },
    })
    const plain = assembleOwnerCta({ opened: { task: { status: 'active' } } })

    expect(ended.assembled.flags.showResume).toBe(true)
    expect(ended.assembled.flags.showEnd).toBe(false)
    expect(google.assembled.flags.showResume).toBe(false)
    expect(archived.assembled.flags.showResume).toBe(false)
    expect(untracked.assembled.flags.showResume).toBe(false)
    expect(completed.assembled.flags.showResume).toBe(false)
    expect(plain.assembled.flags.showResume).toBe(false)
    const overflowItems = get(
      find(get(find(get(ended.assembled, ['renderPlan', 'groups']), { id: 'chips' }), 'rows'), {
        kind: 'overflowChip',
      }),
      'items',
    )
    expect(includes(overflowItems, 'resume')).toBe(true)
    expect(includes(overflowItems, 'end')).toBe(false)
  })

  it('re-enables the Series by its base Task id then dismisses', async () => {
    const { assembled, ports } = assembleOwnerCta({
      taskId: VIRTUAL_OCCURRENCE_ID,
      opened: { task: { status: 'active', recurrence: assign({}, DAILY, { isActive: false }), tracking: TRACKED } },
    })
    const result = await assembled.resume()

    expect(ports.mutateReenable).toHaveBeenCalledWith({ taskId: TASK_ID })
    expect(ports.mutatePause).not.toHaveBeenCalled()
    expect(ports.present.dismiss).toHaveBeenCalledTimes(1)
    expect(ports.present.toast).toHaveBeenCalledWith('Recurrence resumed')
    expect(result).toEqual({ success: true })
  })

  it('presents the Error message and stays open when Resume throws', async () => {
    const { assembled, ports } = assembleOwnerCta(
      { opened: { task: { status: 'active', recurrence: assign({}, DAILY, { isActive: false }) } } },
      { mutateReenable: vi.fn(async () => Promise.reject(new Error('Recurrence is not paused'))) },
    )
    const result = await assembled.resume()

    expect(ports.present.alert).toHaveBeenCalledWith('Error', 'Recurrence is not paused')
    expect(ports.present.dismiss).not.toHaveBeenCalled()
    expect(result).toEqual({ error: expect.any(Error) })
  })

  it('shows End on an existing Series even when tracking is off', () => {
    const { assembled } = assembleOwnerCta({
      opened: {
        task: { status: 'active', recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true } },
      },
    })

    expect(assembled.flags.showEnd).toBe(true)
    expect(assembled.flags.showComplete).toBe(true)
    expect(
      find(get(find(get(assembled, ['renderPlan', 'groups']), { id: 'fields' }), 'rows'), {
        kind: 'dueChip',
      }),
    ).toEqual({ kind: 'dueChip', showEnd: true, showResume: false })
  })

  it('pauses the Series by its base Task id then dismisses', async () => {
    const { assembled, ports } = assembleOwnerCta({
      taskId: VIRTUAL_OCCURRENCE_ID,
      opened: { task: { status: 'active', recurrence: DAILY } },
    })
    const result = await assembled.pause()

    expect(ports.mutatePause).toHaveBeenCalledWith({ taskId: TASK_ID })
    expect(ports.present.dismiss).toHaveBeenCalledTimes(1)
    expect(ports.present.toast).toHaveBeenCalledWith('Recurrence ended')
    expect(result).toEqual({ success: true })
  })

  it('presents the Error message and stays open when Pause throws', async () => {
    const { assembled, ports } = assembleOwnerCta(
      { opened: { task: { status: 'active', recurrence: DAILY } } },
      { mutatePause: vi.fn(async () => Promise.reject(new Error('Series is already paused'))) },
    )
    const result = await assembled.pause()

    expect(ports.present.alert).toHaveBeenCalledWith('Error', 'Series is already paused')
    expect(ports.present.dismiss).not.toHaveBeenCalled()
    expect(result).toEqual({ error: expect.any(Error) })
  })

  it('shows Complete on a tracked Series', () => {
    const { assembled } = assembleOwnerCta({
      opened: {
        task: {
          status: TaskStatus.active,
          recurrence: DAILY,
          tracking: { trackingIntervals: [{ startAt: 1_700_000_000_000 }] },
        },
      },
    })

    expect(assembled.flags.showComplete).toBe(true)
    expect(assembled.flags.showEnd).toBe(true)
  })

  it('snapshots My Done true from shareState myDoneAt', () => {
    const { assembled } = assembleOwnerCta({
      opened: {
        shareState: assign({}, ownerShareState, {
          myMembership: { teamId: 'team_1', myDoneAt: 1_700_000_000_000 },
        }),
      },
    })

    expect(assembled.myDone).toBe(true)
  })

  it('snapshots My Done false when shareState has no myDoneAt', () => {
    const { assembled } = assembleOwnerCta()

    expect(assembled.myDone).toBe(false)
  })

  it('keeps My Done snapshot when Recurrence-dirty', async () => {
    const { assembled, ports } = assembleOwnerCta({
      opened: {
        shareState: assign({}, ownerShareState, {
          myMembership: { teamId: 'team_1', myDoneAt: 1_700_000_000_000 },
        }),
      },
      isRecurrenceDirty: true,
    })

    expect(assembled.myDone).toBe(true)
    expect(await assembled.toggleMyDone(true)).toEqual({ skipped: true })
    expect(ports.mutateMyDone).not.toHaveBeenCalled()
  })

  it('reads header delegate counts from share state', () => {
    const { assembled } = assembleOwnerCta({
      opened: { shareState: assign({}, ownerShareState, { myDoneCount: 1, totalDelegateCount: 3 }) },
    })

    expect(assembled.flags.headerDelegateLabel).toBe('Edit task · 1/3')
    expect(assembled.flags.headerDelegateCounts).toEqual({ marked: 1, total: 3 })
  })

  it('omits header delegate counts when there are no delegates', () => {
    const { assembled } = assembleOwnerCta()

    expect(assembled.flags.headerDelegateLabel).toBeNull()
    expect(assembled.flags.headerDelegateCounts).toBeNull()
  })

  it('shows Place on list for an unplaced delegate', () => {
    const unplacedShareState = assign({}, delegateShareState, { myMembership: { teamId: null } })
    const missingTeamShareState = assign({}, delegateShareState, { myMembership: { teamId: undefined } })
    const placed = assembleEditPage({
      shareState: delegateShareState,
      currentUserId: 'user_delegate',
    })
    const unplaced = assembleEditPage({
      shareState: unplacedShareState,
      currentUserId: 'user_delegate',
    })
    const missingTeam = assembleEditPage({
      shareState: missingTeamShareState,
      currentUserId: 'user_delegate',
    })

    expect(get(placed, ['cta', 'flags', 'showMyDone'])).toBe(true)
    expect(get(placed, ['cta', 'flags', 'showPlaceOnList'])).toBe(false)
    expect(get(unplaced, ['cta', 'flags', 'showPlaceOnList'])).toBe(true)
    expect(get(missingTeam, ['cta', 'flags', 'showPlaceOnList'])).toBe(true)
    expect(get(placed, ['cta', 'flags', 'showComplete'])).toBe(false)
  })

  it('hides owner actions while share state is pending', () => {
    const view = assembleEditPage({
      shareStateStatus: 'pending',
      shareState: null,
      task: { status: 'active', ownerId: 'user_owner' },
    })

    expect(outcomeFlags(get(view, ['cta', 'flags']))).toEqual({
      showComplete: false,
      showArchive: false,
      showUnarchive: false,
      showEnd: false,
    })
    expect(ownerFlags(get(view, ['cta', 'flags']))).toEqual({
      showDelete: false,
      showTeamSelector: false,
      showOwnerOnlyEditChrome: false,
    })
  })

  it('keeps owner chrome on share-state error when task owner matches current user', () => {
    const view = assembleEditPage({
      shareStateStatus: 'error',
      shareState: null,
    })

    expect(ownerFlags(get(view, ['cta', 'flags']))).toEqual({
      showDelete: true,
      showTeamSelector: true,
      showOwnerOnlyEditChrome: false,
    })
    expect(get(view, ['cta', 'flags', 'headerTrailing'])).toBe('share')
  })

  it('hides owner chrome on share-state error for non-owners', () => {
    const view = assembleEditPage({
      shareStateStatus: 'error',
      shareState: null,
      currentUserId: 'user_delegate',
    })

    expect(ownerFlags(get(view, ['cta', 'flags']))).toEqual({
      showDelete: false,
      showTeamSelector: false,
      showOwnerOnlyEditChrome: false,
    })
  })

  const groupById = (groups: TaskEditChromeGroup[], id: TaskEditChromeGroup['id']) => find(groups, { id })
  const toolbarRows = (plan: { groups: TaskEditChromeGroup[] }) =>
    get(groupById(get(plan, 'groups'), 'toolbar'), 'rows')

  const GOOGLE_SYNC_BANNER =
    'This event is synced from Google Calendar. Some fields can only be edited in Google Calendar.'
  const DATE_LOCKED_ALERT = {
    title: 'Date locked',
    body: 'This task is synced from Google Calendar.',
  }

  it('returns a render plan with present owner chrome rows and omits empty banner and outcomes', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { status: 'active' } },
    })
    const plan = get(assembled, 'renderPlan')

    expect(get(plan, 'header')).toEqual({
      title: 'Edit task',
      trailing: 'share',
      showDiscard: false,
    })
    expect(get(plan, 'groups')).toEqual([
      {
        id: 'toolbar',
        rows: [{ kind: 'complete' }, { kind: 'archive' }, { kind: 'delete' }],
      },
      {
        id: 'fields',
        rows: [
          { kind: 'title', showComplete: true },
          { kind: 'dueChip', showEnd: false, showResume: false },
          { kind: 'teamSelector' },
          { kind: 'priority' },
          { kind: 'tags' },
          { kind: 'description' },
          { kind: 'attachments' },
          { kind: 'reminders' },
          { kind: 'habitThread' },
        ],
      },
      {
        id: 'chips',
        rows: [{ kind: 'overflowChip', items: ['archive', 'delete'] }],
      },
    ])
    expect(get(plan, 'overlays')).toEqual({ placeSheet: false })
    expect(get(plan, 'fieldLock')).toEqual({
      isGoogleTask: false,
      canEditDateTime: true,
      dateLockedAlert: null,
      allowClearRecurrence: true,
    })
    expect(groupById(get(plan, 'groups'), 'banner')).toBeUndefined()
    expect(groupById(get(plan, 'groups'), 'outcomes')).toBeUndefined()
  })

  it('places Google banner copy on the banner row and locks fields from one Google-lock owner row', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { externalSource: { kind: ExternalTaskSourceKind.GoogleEvent }, status: 'active' } },
    })
    const plan = get(assembled, 'renderPlan')

    expect(groupById(get(plan, 'groups'), 'banner')).toEqual({
      id: 'banner',
      rows: [{ kind: 'googleSyncBanner', copy: GOOGLE_SYNC_BANNER }],
    })
    expect(get(groupById(get(plan, 'groups'), 'chips'), 'rows')).toEqual([{ kind: 'overflowChip', items: ['archive'] }])
    expect(get(plan, ['header', 'trailing'])).toBe('empty')
    expect(get(plan, 'fieldLock')).toEqual({
      isGoogleTask: true,
      canEditDateTime: false,
      dateLockedAlert: DATE_LOCKED_ALERT,
      allowClearRecurrence: true,
    })
  })

  it('does not allow clearing Recurrence once the opened Task has an RRULE', () => {
    const { assembled } = assembleOwnerCta({
      opened: {
        task: { status: 'active', recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true } },
      },
    })
    expect(get(assembled, ['renderPlan', 'fieldLock', 'allowClearRecurrence'])).toBe(false)
  })

  it('uses Recurrence-dirty header chrome and drops outcome overflow', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { status: 'active' } },
      isRecurrenceDirty: true,
    })
    const plan = get(assembled, 'renderPlan')

    expect(get(plan, 'header')).toEqual({
      title: 'Edit task',
      trailing: 'save',
      showDiscard: true,
    })
    expect(get(groupById(get(plan, 'groups'), 'fields'), 'rows.0')).toEqual({
      kind: 'title',
      showComplete: false,
    })
    expect(get(groupById(get(plan, 'groups'), 'fields'), 'rows.1')).toEqual({
      kind: 'dueChip',
      showEnd: false,
      showResume: false,
    })
    expect(groupById(get(plan, 'groups'), 'chips')).toBeUndefined()
  })

  it('hides Complete and Archive in the render plan when share is pending and Recurrence-dirty', () => {
    const pendingView = assembleEditPage({
      shareStateStatus: 'pending',
      shareState: null,
    })
    const { assembled } = assembleOwnerCta({
      shareRole: get(pendingView, 'shareRole'),
      opened: { task: { status: 'active' } },
      isRecurrenceDirty: true,
    })
    const plan = get(assembled, 'renderPlan')

    expect(get(groupById(get(plan, 'groups'), 'fields'), 'rows.0')).toEqual({
      kind: 'title',
      showComplete: false,
    })
    expect(groupById(get(plan, 'groups'), 'outcomes')).toBeUndefined()
    expect(groupById(get(plan, 'groups'), 'chips')).toBeUndefined()
  })

  it('groups delegate outcomes and opens the place sheet when a base Task id is present', () => {
    const unplacedShareState = assign({}, delegateShareState, { myMembership: { teamId: null } })
    const view = assembleEditPage({
      shareState: unplacedShareState,
      currentUserId: 'user_delegate',
    })
    const plan = get(view, ['cta', 'renderPlan'])

    expect(get(groupById(get(plan, 'groups'), 'fields'), 'rows')).toEqual([
      { kind: 'title', showComplete: false },
      { kind: 'dueChip', showEnd: false, showResume: false },
      { kind: 'tags' },
      { kind: 'description' },
      { kind: 'attachments' },
    ])
    expect(groupById(get(plan, 'groups'), 'outcomes')).toEqual({
      id: 'outcomes',
      rows: [{ kind: 'myDone' }, { kind: 'placeOnList' }],
    })
    expect(groupById(get(plan, 'groups'), 'footer')).toBeUndefined()
    expect(groupById(get(plan, 'groups'), 'chips')).toBeUndefined()
    expect(get(plan, 'overlays')).toEqual({ placeSheet: true })
  })

  it('keeps Place on list present without a place sheet when the base Task id is missing', () => {
    const unplacedShareState = assign({}, delegateShareState, { myMembership: { teamId: null } })
    const view = assembleEditPage({
      shareState: unplacedShareState,
      currentUserId: 'user_delegate',
      taskId: '',
    })
    const plan = get(view, ['cta', 'renderPlan'])

    expect(get(groupById(get(plan, 'groups'), 'outcomes'), 'rows')).toEqual([
      { kind: 'myDone' },
      { kind: 'placeOnList' },
    ])
    expect(get(plan, 'overlays')).toEqual({ placeSheet: false })
  })

  it('renders the delegate label at read time as the header title', () => {
    const { assembled } = assembleOwnerCta({
      opened: {
        shareState: assign({}, ownerShareState, { myDoneCount: 1, totalDelegateCount: 2 }),
        task: { status: 'active' },
      },
    })

    expect(get(assembled, ['renderPlan', 'header', 'title'])).toBe('Edit task · 1/2')
  })

  it('keeps toolbar delegate counts when Recurrence-dirty and hides Complete and Archive', () => {
    const { assembled } = assembleOwnerCta({
      opened: {
        shareState: assign({}, ownerShareState, { myDoneCount: 1, totalDelegateCount: 3 }),
        task: { status: 'active' },
      },
      isRecurrenceDirty: true,
    })

    expect(toolbarRows(get(assembled, 'renderPlan'))).toEqual([{ kind: 'delegateCounts', marked: 1, total: 3 }])
  })

  it('omits Delete and Unarchive from the toolbar for a Google-lock owner', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { status: 'active', externalSource: { kind: ExternalTaskSourceKind.GoogleEvent } } },
    })

    expect(toolbarRows(get(assembled, 'renderPlan'))).toEqual([{ kind: 'complete' }, { kind: 'archive' }])
  })

  it('leaves the Habit link thread off a Google-lock owner’s Task', () => {
    const { assembled } = assembleOwnerCta({
      opened: { task: { status: 'active', externalSource: { kind: ExternalTaskSourceKind.GoogleEvent } } },
    })
    const fieldKinds = map(get(groupById(get(assembled, ['renderPlan', 'groups']), 'fields'), 'rows'), 'kind')

    expect(fieldKinds).toContain('reminders')
    expect(fieldKinds).not.toContain('habitThread')
  })
})

const deferred = () => {
  const handle: {
    promise: Promise<void>
    resolve: () => void
  } = assign(
    {
      resolve: () => undefined,
    },
    {
      promise: Promise.resolve(),
    },
  )
  handle.promise = new Promise<void>((resolve) => {
    handle.resolve = resolve
  })
  return handle
}

const fakeAdapterPorts = (overrides: Partial<TaskEditCtaPorts> = {}): TaskEditCtaPorts => {
  const assemble = fakePorts()
  return assign(
    pick(assemble, MUTATE_KEYS),
    {
      present: assign({}, get(assemble, 'present'), get(overrides, 'present')),
    },
    pick(overrides, MUTATE_KEYS),
  )
}

describe('createTaskEditCta', () => {
  it('maps grouped present onto assemble Alert, confirm, toast, and dismiss', async () => {
    const error = new Error('boom')
    const present = {
      alert: vi.fn(),
      confirm: vi.fn(async () => true),
      toast: vi.fn(),
      dismiss: vi.fn(),
    }
    const ports = fakeAdapterPorts({
      present,
      mutateArchive: vi.fn(async () => {
        throw error
      }),
    })
    const assembled = createTaskEditCta(ports).assemble(
      ownerActionInput({ opened: { unarchiveScope: { scope: 'single' } } }),
    )

    const archiveResult = await assembled.archive()
    expect(present.alert).toHaveBeenCalledWith('Error', 'Something went wrong. Please try again.')
    expect(present.dismiss).not.toHaveBeenCalled()
    expect(archiveResult).toEqual({ error })

    const deleteResult = await assembled.delete()
    expect(present.confirm).toHaveBeenCalledTimes(1)
    expect(present.dismiss).toHaveBeenCalledTimes(1)
    expect(deleteResult).toEqual({ success: true })

    const unarchiveResult = await assembled.unarchive()
    expect(present.toast).toHaveBeenCalledWith('Task unarchived successfully')
    expect(present.dismiss).toHaveBeenCalledTimes(2)
    expect(unarchiveResult).toEqual({ success: true })
  })

  it('sets Pause pending while mutatePause is in-flight, refuses a second End, then clears pending', async () => {
    const hang = deferred()
    const ports = fakeAdapterPorts({
      mutatePause: vi.fn(() => hang.promise),
    })
    const cta = createTaskEditCta(ports)
    const assembled = cta.assemble(
      ownerActionInput({
        opened: {
          task: { status: 'active', recurrence: DAILY },
        },
      }),
    )

    const first = assembled.pause()
    await vi.waitFor(() => expect(ports.mutatePause).toHaveBeenCalledTimes(1))

    expect(get(cta.getPending(), 'isPausePending')).toBe(true)
    expect(get(cta.assemble(ownerActionInput()), 'isPausePending')).toBe(true)

    const second = await assembled.pause()
    expect(second).toEqual({ skipped: true })
    expect(ports.mutatePause).toHaveBeenCalledTimes(1)

    hang.resolve()
    await first

    expect(get(cta.getPending(), 'isPausePending')).toBe(false)
  })

  it('sets My Done pending while mutateMyDone is in-flight, then clears pending after settle', async () => {
    const hang = deferred()
    const ports = fakeAdapterPorts({
      mutateMyDone: vi.fn(() => hang.promise),
    })
    const cta = createTaskEditCta(ports)
    const assembled = cta.assemble(ownerActionInput())

    const first = assembled.toggleMyDone(true)
    await vi.waitFor(() => expect(ports.mutateMyDone).toHaveBeenCalledTimes(1))

    expect(get(cta.getPending(), 'isMyDonePending')).toBe(true)
    expect(get(cta.assemble(ownerActionInput()), 'isMyDonePending')).toBe(true)

    hang.resolve()
    await first

    expect(get(cta.getPending(), 'isMyDonePending')).toBe(false)
    expect(get(cta.assemble(ownerActionInput()), 'isMyDonePending')).toBe(false)
  })
})
