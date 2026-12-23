import { describe, expect, it, vi } from 'vitest'
import { assign, filter, get, map } from 'lodash'
import { getUserTimezone, startOfLocalDay } from '@karine/datetime'
import { Priority } from '@karine/types'
import { occurrenceId } from '@karine/types/series'
import type { TaskEditShareRole } from '../edit'
import * as persistExports from '../persist'
import {
  createTaskEditPersist,
  EDIT_LEAVE_PENDING_TIMEOUT_MS,
  type TaskEditLeaveBeforeRemoveEvent,
  type TaskEditPersistBindLeave,
  type TaskEditPersistForm,
  type TaskEditPersistOpenedTask,
  type TaskEditPersistPorts,
  type TaskFormValues,
} from '../persist'

describe('Task edit persist public interface', () => {
  it('does not export mapping, save, or leave helpers', () => {
    const leakedHelpers = [
      'mapTaskToFormValues',
      'planEditSave',
      'attemptTaskEditLeave',
      'createTaskEditLeaveController',
      'createTaskEditLeaveHost',
      'getEmptyFormValues',
    ]
    expect(filter(leakedHelpers, (name) => get(persistExports, name) !== undefined)).toEqual([])
  })
})

const ownerRole: TaskEditShareRole = {
  isOwner: true,
  isDelegate: false,
  isShareChromeAvailable: true,
  isShareStatePending: false,
}

const delegateRole: TaskEditShareRole = {
  isOwner: false,
  isDelegate: true,
  isShareChromeAvailable: true,
  isShareStatePending: false,
}

const pendingRole: TaskEditShareRole = {
  isOwner: false,
  isDelegate: false,
  isShareChromeAvailable: false,
  isShareStatePending: true,
}

const errorUnknownRole: TaskEditShareRole = {
  isOwner: false,
  isDelegate: false,
  isShareChromeAvailable: false,
  isShareStatePending: false,
}

const occurrenceDueTime = 1_704_067_200_000

const seriesTask: TaskEditPersistOpenedTask = {
  _id: 'task_1',
  title: 'Original',
  description: 'Body',
  tagIds: ['tag_1'],
  priority: Priority.Neutral,
  teamId: 'team_1',
}

const virtualTask: TaskEditPersistOpenedTask = {
  _id: occurrenceId({ kind: 'virtual', seriesRootId: 'task_1', slot: occurrenceDueTime }),
  title: 'Original',
  description: 'Body',
  tagIds: ['tag_1'],
  priority: Priority.Neutral,
  teamId: 'team_1',
  dueTime: occurrenceDueTime,
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
}

const dueTask: TaskEditPersistOpenedTask = assign({}, seriesTask, {
  dueTime: new Date('2026-03-20T15:45:00').getTime(),
})

const seriesRecurringTask: TaskEditPersistOpenedTask = assign({}, dueTask, {
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
})

const seriesRecurringDueTask: TaskEditPersistOpenedTask = assign({}, dueTask, {
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
})

const inactiveRecurringDueTask: TaskEditPersistOpenedTask = assign({}, dueTask, {
  recurrence: { rrule: 'FREQ=WEEKLY', timezone: 'America/New_York', isActive: false },
})

const editedFrom = (formValues: TaskFormValues): TaskFormValues =>
  assign({}, formValues, {
    title: 'Edited',
    description: 'Body',
    tagIds: ['tag_1'],
    priority: Priority.High,
    teamId: 'team_1',
  })

const persistPorts = (
  overrides: {
    mutate?: TaskEditPersistPorts['mutate']
    trigger?: ReturnType<typeof vi.fn>
    cancel?: ReturnType<typeof vi.fn>
  } = {},
): TaskEditPersistPorts & {
  trigger: ReturnType<typeof vi.fn>
  cancel: ReturnType<typeof vi.fn>
  mutate: TaskEditPersistPorts['mutate'] & ReturnType<typeof vi.fn>
} => {
  const trigger = overrides.trigger ?? vi.fn()
  const cancel = overrides.cancel ?? vi.fn()
  const mutate = (overrides.mutate ?? vi.fn(async () => null)) as TaskEditPersistPorts['mutate'] &
    ReturnType<typeof vi.fn>
  return {
    mutate,
    createSchedule: () => ({
      trigger: trigger as () => void,
      cancel: cancel as () => void,
    }),
    trigger,
    cancel,
  }
}

const bindLeavePorts = (overrides: Partial<TaskEditPersistBindLeave> = {}): TaskEditPersistBindLeave =>
  assign(
    {},
    {
      navigateAway: vi.fn(),
      presentAlert: vi.fn(),
      presentConfirm: vi.fn(async () => true),
    },
    overrides,
  )

const absorbOpened = (persist: TaskEditPersistForm, task: TaskEditPersistOpenedTask): TaskFormValues => {
  const opened = persist.opened(task)
  const formValues = opened.formValues as TaskFormValues
  persist.note({ formValues, hasDueDate: get(opened, ['view', 'hasDueDate']) === true })
  return formValues
}

describe('task edit persist leave', () => {
  it('bindLeave leave uses persist flush, not an injected flush', async () => {
    const navigateAway = vi.fn()
    const presentAlert = vi.fn()
    const adapters = persistPorts()
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    const stop = persist.bindLeave(bindLeavePorts({ navigateAway, presentAlert }))
    const allowed = await persist.attemptLeave()
    expect(adapters.mutate).toHaveBeenCalled()
    expect(allowed).toBe(true)
    expect(navigateAway).toHaveBeenCalledTimes(1)
    expect(presentAlert).not.toHaveBeenCalled()
    stop()
  })

  it('bindLeave subscribes beforeRemove and unsubscribes on stop', async () => {
    const preventDefault = vi.fn()
    const resume = vi.fn()
    const unsubscribe = vi.fn()
    let handler: ((event: TaskEditLeaveBeforeRemoveEvent) => void) | undefined
    const adapters = persistPorts()
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    const stop = persist.bindLeave(
      bindLeavePorts({
        subscribeBeforeRemove: (next) => {
          handler = next
          return unsubscribe
        },
      }),
    )
    handler?.({ actionType: 'GO_BACK', preventDefault, resume })
    expect(preventDefault).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(resume).toHaveBeenCalledTimes(1))
    expect(adapters.mutate).toHaveBeenCalled()
    stop()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('leaves a dirty Virtual occurrence after flushing, like the Series head', async () => {
    const navigateAway = vi.fn()
    const adapters = persistPorts()
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, virtualTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    const stop = persist.bindLeave(bindLeavePorts({ navigateAway }))
    const allowed = await persist.attemptLeave()
    expect(allowed).toBe(true)
    expect(navigateAway).toHaveBeenCalledTimes(1)
    expect(adapters.mutate).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'task_1', title: 'Edited' }))
    expect(get(adapters.mutate.mock.calls, [0, 0])).not.toHaveProperty('occurrenceDueTime')
    expect(get(adapters.mutate.mock.calls, [0, 0])).not.toHaveProperty('updateAllNext')
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(persist.view().needsScopeDecision).toBe(false)
    stop()
  })

  it('ignores concurrent leave attempts while flushing', async () => {
    let release!: () => void
    const adapters = persistPorts({
      mutate: vi.fn(
        () =>
          new Promise<null>((resolve) => {
            release = () => resolve(null)
          }),
      ),
    })
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    const stop = persist.bindLeave(bindLeavePorts())
    const first = persist.attemptLeave()
    await Promise.resolve()
    const second = await persist.attemptLeave()
    expect(second).toBe(false)
    expect(adapters.mutate).toHaveBeenCalledTimes(1)
    release()
    expect(await first).toBe(true)
    stop()
  })

  it('does not navigate while share flush is deferred', async () => {
    const navigateAway = vi.fn()
    const persist = createTaskEditPersist(pendingRole, persistPorts())
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    persist.note({ formValues: assign({}, snapshotValues, { priority: Priority.High }), hasDueDate: false })
    const stop = persist.bindLeave(bindLeavePorts({ navigateAway, now: 10_000 }))
    const allowed = await persist.attemptLeave()
    expect(allowed).toBe(false)
    expect(navigateAway).not.toHaveBeenCalled()
    stop()
  })

  it('stays on edit for failed save', async () => {
    const failedNavigate = vi.fn()
    const failed = createTaskEditPersist(
      ownerRole,
      persistPorts({
        mutate: vi.fn(async () => {
          throw new Error('save failed')
        }),
      }),
    )
    const failedValues = absorbOpened(failed, seriesTask)
    failed.note({ formValues: editedFrom(failedValues), hasDueDate: false })
    const stopFailed = failed.bindLeave(bindLeavePorts({ navigateAway: failedNavigate }))
    expect(await failed.attemptLeave()).toBe(false)
    expect(failedNavigate).not.toHaveBeenCalled()
    stopFailed()
  })

  it('presents owner-loss and navigates only after confirm', async () => {
    const navigateAway = vi.fn()
    const presentAlert = vi.fn()
    const persist = createTaskEditPersist(pendingRole, persistPorts())
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    persist.note({
      formValues: assign({}, snapshotValues, { title: 'Changed', priority: Priority.High }),
      hasDueDate: false,
    })
    const stop = persist.bindLeave(bindLeavePorts({ navigateAway, presentAlert }))
    const allowed = await persist.attemptLeave()
    expect(allowed).toBe(false)
    expect(navigateAway).not.toHaveBeenCalled()
    expect(presentAlert).toHaveBeenCalledTimes(1)
    expect(get(presentAlert.mock.calls, [0, 0])).toBe("Couldn't verify share access")
    expect(get(presentAlert.mock.calls, [0, 1])).toBe('Stay to keep editing or leave and lose unsaved owner fields')
    const buttons = get(presentAlert.mock.calls, [0, 2])
    expect(
      map(buttons, (button) => ({
        text: get(button, 'text'),
        style: get(button, 'style'),
      })),
    ).toEqual([
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', style: 'destructive' },
    ])
    const leaveButton = get(buttons, 1)
    get(leaveButton, 'onPress')()
    expect(navigateAway).toHaveBeenCalledTimes(1)
    stop()
  })

  it('does not navigate when persist flush maps a save failure', async () => {
    const navigateAway = vi.fn()
    const persist = createTaskEditPersist(
      ownerRole,
      persistPorts({
        mutate: vi.fn(async () => {
          throw new Error('flush failed')
        }),
      }),
    )
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    const stop = persist.bindLeave(bindLeavePorts({ navigateAway }))
    const allowed = await persist.attemptLeave()
    expect(allowed).toBe(false)
    expect(navigateAway).not.toHaveBeenCalled()
    stop()
  })

  it('presents the timeout alert after the pending leave delay', async () => {
    const presentAlert = vi.fn()
    const persist = createTaskEditPersist(pendingRole, persistPorts())
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    persist.note({ formValues: assign({}, snapshotValues, { priority: Priority.High }), hasDueDate: false })
    let now = 1_000
    persist.bindLeave(bindLeavePorts({ presentAlert, now }))
    await persist.attemptLeave()
    vi.useFakeTimers()
    const stop = persist.bindLeave(bindLeavePorts({ presentAlert }), {
      intervalMs: 500,
      now: () => now,
    })
    now += EDIT_LEAVE_PENDING_TIMEOUT_MS - 1
    vi.advanceTimersByTime(500)
    expect(EDIT_LEAVE_PENDING_TIMEOUT_MS).toBe(8000)
    expect(presentAlert).not.toHaveBeenCalled()
    now += 1
    vi.advanceTimersByTime(500)
    expect(presentAlert).toHaveBeenCalledTimes(1)
    now += 500
    vi.advanceTimersByTime(500)
    expect(presentAlert).toHaveBeenCalledTimes(1)
    stop()
    vi.useRealTimers()
  })

  it('prevents beforeRemove and attempts leave', async () => {
    const preventDefault = vi.fn()
    const resume = vi.fn()
    const adapters = persistPorts()
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    const stop = persist.bindLeave(bindLeavePorts())
    persist.beforeRemove({ actionType: 'GO_BACK', preventDefault, resume })
    expect(preventDefault).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(resume).toHaveBeenCalledTimes(1))
    expect(adapters.mutate).toHaveBeenCalled()
    stop()
  })

  it('lets inbox-first resume REPLACE leave without flush', () => {
    const preventDefault = vi.fn()
    const resume = vi.fn()
    const adapters = persistPorts()
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    const stop = persist.bindLeave(bindLeavePorts())
    persist.beforeRemove({ actionType: 'REPLACE', preventDefault, resume })
    expect(preventDefault).not.toHaveBeenCalled()
    expect(adapters.mutate).not.toHaveBeenCalled()
    expect(resume).not.toHaveBeenCalled()
    stop()
  })

  it('bindLeave REPLACE through subscribeBeforeRemove does not flush', () => {
    const preventDefault = vi.fn()
    const resume = vi.fn()
    const adapters = persistPorts()
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    let handler: ((event: TaskEditLeaveBeforeRemoveEvent) => void) | undefined
    const stop = persist.bindLeave(
      bindLeavePorts({
        subscribeBeforeRemove: (next) => {
          handler = next
          return () => undefined
        },
      }),
    )
    handler?.({ actionType: 'REPLACE', preventDefault, resume })
    expect(preventDefault).not.toHaveBeenCalled()
    expect(adapters.mutate).not.toHaveBeenCalled()
    expect(resume).not.toHaveBeenCalled()
    stop()
  })

  it('resumes blocked leave after share settles a queued flush', async () => {
    const navigateAway = vi.fn()
    const persist = createTaskEditPersist(pendingRole, persistPorts())
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    persist.note({ formValues: assign({}, snapshotValues, { priority: Priority.High }), hasDueDate: false })
    const stop = persist.bindLeave(bindLeavePorts({ navigateAway, now: 1_000 }))
    await persist.attemptLeave()
    expect(navigateAway).not.toHaveBeenCalled()

    await persist.share({
      shareRole: ownerRole,
      status: 'success',
      canDelegateEdit: false,
    })
    await vi.waitFor(() => expect(navigateAway).toHaveBeenCalledTimes(1))
    stop()
  })

  it('discards Recurrence edits after confirm then leaves', async () => {
    const presentConfirm = vi.fn(async () => true)
    const navigateAway = vi.fn()
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const snapshotValues = absorbOpened(persist, virtualTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(persist.view().isDirty).toBe(true)
    const stop = persist.bindLeave(bindLeavePorts({ navigateAway, presentConfirm }))
    const result = await persist.discardRecurrence()

    expect(presentConfirm).toHaveBeenCalledTimes(1)
    expect(get(presentConfirm.mock.calls, [0, 0])).toEqual({
      title: 'Discard changes?',
      body: 'This occurrence will not be updated.',
      buttons: [
        { text: 'Cancel', style: 'cancel', role: 'cancel' },
        { text: 'Discard', style: 'destructive', role: 'confirm' },
      ],
    })
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(navigateAway).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ discarded: true })
    stop()
  })

  it('stays when Recurrence discard confirm is cancelled', async () => {
    const presentConfirm = vi.fn(async () => false)
    const navigateAway = vi.fn()
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const snapshotValues = absorbOpened(persist, virtualTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(persist.view().isDirty).toBe(true)
    const stop = persist.bindLeave(bindLeavePorts({ navigateAway, presentConfirm }))
    const result = await persist.discardRecurrence()

    expect(presentConfirm).toHaveBeenCalledTimes(1)
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(persist.view().isDirty).toBe(true)
    expect(navigateAway).not.toHaveBeenCalled()
    expect(result).toEqual({ skipped: true })
    stop()
  })
})

describe('createTaskEditPersist', () => {
  it('opened maps the Task into form values and hasDueDate', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const applied = persist.opened(dueTask)
    expect(applied.formValues?.title).toBe('Original')
    expect(applied.formValues?.description).toBe('Body')
    expect(applied.formValues?.tagIds).toEqual(['tag_1'])
    expect(applied.formValues?.priority).toBe(Priority.Neutral)
    expect(applied.formValues?.teamId).toBe('team_1')
    expect(applied.formValues?.dueDate).toEqual(new Date(dueTask.dueTime as number))
    expect(applied.formValues?.dueTime).toEqual(new Date(dueTask.dueTime as number))
    expect(applied.view.hasDueDate).toBe(true)

    const virtual = persist.opened(virtualTask)
    expect(virtual.formValues?.recurrenceRrule).toBe('FREQ=DAILY')
    expect(virtual.view.hasDueDate).toBe(true)

    const midnightToday = new Date(startOfLocalDay(Date.now(), getUserTimezone()))
    const series = persist.opened(seriesTask)
    expect(series.formValues?.dueDate).toEqual(midnightToday)
    expect(series.formValues?.dueTime).toEqual(midnightToday)
    expect(series.view.hasDueDate).toBe(false)
  })

  it('opened without a Task uses empty form values', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const applied = persist.opened(null)
    const midnightToday = new Date(startOfLocalDay(Date.now(), getUserTimezone()))
    expect(applied.formValues?.title).toBe('')
    expect(applied.formValues?.tagIds).toEqual([])
    expect(applied.formValues?.priority).toBe(Priority.Neutral)
    expect(applied.formValues?.recurrenceRrule).toBeNull()
    expect(applied.formValues?.dueDate).toEqual(midnightToday)
    expect(applied.view.hasDueDate).toBe(false)
  })

  it('opened then note reports dirty through view without exposing live', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const opened = persist.opened(seriesTask)
    const snapshotValues = opened.formValues as TaskFormValues
    const applied = persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    expect(applied.view.isDirty).toBe(true)
    expect(applied.view.hasDueDate).toBe(false)
    expect(persist.view()).toEqual(applied.view)
    expect(applied).not.toHaveProperty('live')
  })

  it('absorbs the first note after baseline then schedules later dirty notes', () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const opened = persist.opened(seriesTask)
    const snapshotValues = opened.formValues as TaskFormValues
    persist.note({ formValues: snapshotValues, hasDueDate: false })
    expect(ports.trigger).not.toHaveBeenCalled()
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
  })

  it('schedules autosave on a dirty Virtual occurrence', () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const opened = persist.opened(virtualTask)
    const snapshotValues = opened.formValues as TaskFormValues
    persist.note({ formValues: snapshotValues, hasDueDate: true })
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    expect(ports.trigger).toHaveBeenCalled()
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(persist.view().isDirty).toBe(true)
  })

  it('share pending blocks owner payload; cached delegate survives share error', async () => {
    const persist = createTaskEditPersist(delegateRole, persistPorts())
    const opened = persist.opened(seriesTask)
    const snapshotValues = opened.formValues as TaskFormValues
    persist.note({ formValues: snapshotValues, hasDueDate: false })
    const pending = await persist.share({ shareRole: pendingRole, status: 'pending' })
    expect(pending.view.saveMode).toEqual({ blockOwnerPayloadAutosave: true, isDelegateEdit: false })

    const delegated = await persist.share({
      shareRole: delegateRole,
      status: 'success',
      canDelegateEdit: true,
    })
    expect(delegated.view.saveMode).toEqual({ blockOwnerPayloadAutosave: false, isDelegateEdit: true })

    const afterError = await persist.share({ shareRole: errorUnknownRole, status: 'error' })
    expect(afterError.view.saveMode).toEqual({ blockOwnerPayloadAutosave: false, isDelegateEdit: true })
  })

  it('clearDue writes through mutate and reports hasDueDate false', async () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const opened = persist.opened(dueTask)
    const snapshotValues = opened.formValues as TaskFormValues
    const values = editedFrom(snapshotValues)
    persist.note({ formValues: values, hasDueDate: true })
    const applied = await persist.clearDue(values, ownerRole)
    expect(applied.view.hasDueDate).toBe(false)
    expect(ports.mutate).toHaveBeenCalled()
  })

  it('clearDue does not mutate when owner payload is blocked', async () => {
    const blockedPorts = persistPorts()
    const blocked = createTaskEditPersist(errorUnknownRole, blockedPorts)
    const opened = blocked.opened(dueTask)
    const snapshotValues = opened.formValues as TaskFormValues
    const values = editedFrom(snapshotValues)
    blocked.note({ formValues: values, hasDueDate: true })
    await blocked.share({ shareRole: errorUnknownRole, status: 'error' })
    const applied = await blocked.clearDue(values, errorUnknownRole)
    expect(applied.view.hasDueDate).toBe(false)
    expect(blockedPorts.mutate).not.toHaveBeenCalled()
  })

  it('note with hasDueDate true is the persist on-path', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const opened = persist.opened(seriesTask)
    const snapshotValues = opened.formValues as TaskFormValues
    persist.note({ formValues: snapshotValues, hasDueDate: false })
    const applied = persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    expect(applied.view.hasDueDate).toBe(true)
  })

  it('save uses the last noted values and returns patches', async () => {
    const ports = persistPorts({
      mutate: vi.fn(async () => ({ title: 'Normalized', tagIds: ['tag_new'] })),
    })
    const persist = createTaskEditPersist(ownerRole, ports)
    const opened = persist.opened(seriesTask)
    const snapshotValues = opened.formValues as TaskFormValues
    const values = editedFrom(snapshotValues)
    persist.note({ formValues: values, hasDueDate: false })
    const applied = await persist.save(values)
    expect(applied.outcome).toBe('saved')
    expect(applied.patches).toEqual({ title: 'Normalized', tagIds: ['tag_new'] })
    expect(ports.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 'task_1',
        title: 'Edited',
        description: 'Body',
        tagIds: ['tag_1'],
        priority: Priority.High,
        teamId: 'team_1',
        dueTime: null,
      }),
    )
    expect(get(ports.mutate.mock.calls, [0, 0])).not.toHaveProperty('occurrenceDueTime')
    expect(get(ports.mutate.mock.calls, [0, 0])).not.toHaveProperty('updateAllNext')
  })

  it('save on a Virtual occurrence writes the live Series without occurrenceDueTime or updateAllNext', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const opened = persist.opened(virtualTask)
    const snapshotValues = opened.formValues as TaskFormValues
    const values = editedFrom(snapshotValues)
    persist.note({ formValues: snapshotValues, hasDueDate: true })
    persist.note({ formValues: values, hasDueDate: true })
    const applied = await persist.save(values)
    expect(applied.outcome).toBe('saved')
    expect(applied.view.needsScopeDecision).toBe(false)
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 'task_1',
        title: 'Edited',
      }),
    )
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('occurrenceDueTime')
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('updateAllNext')
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('dueTime')
  })

  it('save of No recurrence on a Virtual occurrence is blocked and does not Split', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const virtualDue = assign({}, virtualTask, { dueTime: occurrenceDueTime })
    const opened = persist.opened(virtualDue)
    const snapshotValues = opened.formValues as TaskFormValues
    const values = assign({}, snapshotValues, { recurrenceRrule: null })
    persist.note({ formValues: snapshotValues, hasDueDate: true })
    persist.note({ formValues: values, hasDueDate: true })
    const applied = await persist.save(values)
    expect(applied.outcome).toBe('blocked')
    expect(mutate).not.toHaveBeenCalled()
  })

  it('save of No recurrence on a Series head is blocked', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const opened = persist.opened(seriesRecurringTask)
    const snapshotValues = opened.formValues as TaskFormValues
    const values = assign({}, snapshotValues, { recurrenceRrule: null })
    persist.note({ formValues: snapshotValues, hasDueDate: true })
    persist.note({ formValues: values, hasDueDate: true })
    const applied = await persist.save(values)
    expect(applied.outcome).toBe('blocked')
    expect(mutate).not.toHaveBeenCalled()
  })

  it('save after clearing due date on an active Series is blocked', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesRecurringDueTask)
    const values = editedFrom(snapshotValues)
    persist.note({ formValues: values, hasDueDate: false })
    const applied = await persist.save(values)
    expect(applied.outcome).toBe('blocked')
    expect(mutate).not.toHaveBeenCalled()
  })

  it('clearDue on an active Series clears the date and the repeat in one write', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesRecurringDueTask)
    const applied = await persist.clearDue(snapshotValues, ownerRole)
    expect(applied.view.hasDueDate).toBe(false)
    expect(get(applied, ['formSync', 'values', 'recurrenceRrule'])).toBeNull()
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 'task_1',
        dueTime: null,
        recurrence: null,
      }),
    )
  })

  it('clearDue after saving a repeat clears that repeat with the date', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, dueTask)
    const repeating = assign({}, snapshotValues, { recurrenceRrule: 'FREQ=DAILY' })
    persist.note({ formValues: snapshotValues, hasDueDate: true })
    persist.note({ formValues: repeating, hasDueDate: true })
    await persist.save(repeating)
    mutate.mockClear()

    const applied = await persist.clearDue(repeating, ownerRole)

    expect(applied.view.hasDueDate).toBe(false)
    expect(get(applied, ['formSync', 'values', 'recurrenceRrule'])).toBeNull()
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        dueTime: null,
        recurrence: null,
      }),
    )
  })

  it('save after clearing due date on a Virtual occurrence is blocked', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const virtualDue = assign({}, virtualTask, { dueTime: occurrenceDueTime })
    const snapshotValues = absorbOpened(persist, virtualDue)
    const values = editedFrom(snapshotValues)
    persist.note({ formValues: values, hasDueDate: false })
    const applied = await persist.save(values)
    expect(applied.outcome).toBe('blocked')
    expect(mutate).not.toHaveBeenCalled()
  })

  it('delegate save omits priority, team, and Recurrence from mutate args', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(delegateRole, persistPorts({ mutate }))
    const opened = persist.opened(seriesTask)
    const snapshotValues = opened.formValues as TaskFormValues
    const values = editedFrom(snapshotValues)
    await persist.share({
      shareRole: delegateRole,
      status: 'success',
      canDelegateEdit: true,
    })
    persist.note({ formValues: snapshotValues, hasDueDate: false })
    persist.note({ formValues: values, hasDueDate: false })
    const applied = await persist.save(values)
    expect(applied.outcome).toBe('saved')
    expect(mutate).toHaveBeenCalledWith({
      taskId: 'task_1',
      title: 'Edited',
      description: 'Body',
      tagIds: ['tag_1'],
      dueTime: null,
    })
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('priority')
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('teamId')
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('recurrence')
  })

  it('discard restores snapshot values with no write', () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const opened = persist.opened(seriesTask)
    const snapshotValues = opened.formValues as TaskFormValues
    persist.note({ formValues: snapshotValues, hasDueDate: false })
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    const applied = persist.discard()
    expect(applied.restore?.formValues.title).toBe('Original')
    expect(ports.mutate).not.toHaveBeenCalled()
  })

  it('flush defers while share is pending then share settles the queued flush', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(pendingRole, persistPorts({ mutate }))
    const opened = persist.opened(seriesTask)
    const snapshotValues = opened.formValues as TaskFormValues
    persist.note({ formValues: snapshotValues, hasDueDate: false })
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    const dirty = { formValues: assign({}, snapshotValues, { priority: Priority.High }), hasDueDate: false }
    persist.note(dirty)
    const flushed = await persist.flush(dirty)
    expect(flushed.flushResult).toBe('deferred')
    expect(mutate).not.toHaveBeenCalled()

    const settled = await persist.share({
      shareRole: ownerRole,
      status: 'success',
      canDelegateEdit: false,
    })
    expect(mutate).toHaveBeenCalled()
    expect(settled.settled).toBe('saved')
  })

  it('save is a noop when the form matches the opened snapshot', async () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const snapshotValues = absorbOpened(persist, seriesTask)
    const applied = await persist.save(snapshotValues)
    expect(applied.outcome).toBe('noop')
    expect(ports.mutate).not.toHaveBeenCalled()
  })

  it('save is blocked when there is no opened Task', async () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const empty = persist.opened(null)
    const applied = await persist.save(empty.formValues as TaskFormValues)
    expect(applied.outcome).toBe('blocked')
    expect(ports.mutate).not.toHaveBeenCalled()
  })

  it('save reports error when mutate throws', async () => {
    const persist = createTaskEditPersist(
      ownerRole,
      persistPorts({
        mutate: vi.fn(async () => {
          throw new Error('save failed')
        }),
      }),
    )
    const snapshotValues = absorbOpened(persist, seriesTask)
    const applied = await persist.save(editedFrom(snapshotValues))
    expect(applied.outcome).toBe('error')
    expect(applied.error).toBeInstanceOf(Error)
  })

  it('save uses submitted values when mutate returns null', async () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate: vi.fn(async () => null) }))
    const snapshotValues = absorbOpened(persist, seriesTask)
    const applied = await persist.save(editedFrom(snapshotValues))
    expect(applied.outcome).toBe('saved')
    expect(applied.patches).toEqual({})
  })

  it('save packs combined dueTimeMs and Recurrence on an owner Series head', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesRecurringTask)
    const dueDate = new Date('2026-04-01T00:00:00')
    const dueTime = new Date('2026-01-01T10:00:00')
    const values = assign({}, editedFrom(snapshotValues), {
      dueDate,
      dueTime,
      recurrenceRrule: 'FREQ=DAILY',
    })
    persist.note({ formValues: values, hasDueDate: true })
    const applied = await persist.save(values)
    expect(applied.outcome).toBe('saved')
    expect(applied.view.needsScopeDecision).toBe(false)
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 'task_1',
        dueTime: new Date('2026-04-01T10:00:00').getTime(),
        recurrence: {
          rrule: 'FREQ=DAILY',
          timezone: 'UTC',
          isActive: true,
        },
      }),
    )
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('occurrenceDueTime')
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('updateAllNext')
  })

  it('save preserves inactive Recurrence and activates a new rrule', async () => {
    const mutate = vi.fn(async () => null)
    const inactive = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const inactiveValues = absorbOpened(inactive, inactiveRecurringDueTask)
    await inactive.save(assign({}, editedFrom(inactiveValues), { recurrenceRrule: 'FREQ=WEEKLY' }))
    expect(get(mutate.mock.calls, [0, 0, 'recurrence'])).toEqual({
      rrule: 'FREQ=WEEKLY',
      timezone: 'America/New_York',
      isActive: false,
    })

    mutate.mockClear()
    const added = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const addedValues = absorbOpened(added, seriesTask)
    const dueDate = new Date('2026-04-01T00:00:00')
    const dueTime = new Date('2026-01-01T09:30:00')
    const withRecurrence = assign({}, editedFrom(addedValues), {
      dueDate,
      dueTime,
      recurrenceRrule: 'FREQ=MONTHLY',
    })
    added.note({ formValues: withRecurrence, hasDueDate: true })
    await added.save(withRecurrence)
    expect(get(mutate.mock.calls, [0, 0, 'dueTime'])).toBe(new Date('2026-04-01T09:30:00').getTime())
    expect(get(mutate.mock.calls, [0, 0, 'recurrence'])).toMatchObject({
      rrule: 'FREQ=MONTHLY',
      isActive: true,
    })
  })

  it('save on a Series head with Recurrence does not ask for scope', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesRecurringTask)
    const applied = await persist.save(editedFrom(snapshotValues))
    expect(applied.outcome).toBe('saved')
    expect(applied.view.needsScopeDecision).toBe(false)
    expect(mutate).toHaveBeenCalled()
  })

  it('a Series head field change is not Recurrence-dirty', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const snapshotValues = absorbOpened(persist, seriesRecurringTask)
    const applied = persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    expect(applied.view.isDirty).toBe(true)
    expect(applied.view.isRecurrenceDirty).toBe(false)
  })

  it('save packs midnight day-level due as local day start', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesTask)
    const dueDate = new Date('2026-04-01T00:00:00')
    const dueTime = new Date('2026-04-01T00:00:00')
    const values = assign({}, editedFrom(snapshotValues), { dueDate, dueTime })
    persist.note({ formValues: values, hasDueDate: true })
    const applied = await persist.save(values)
    expect(applied.outcome).toBe('saved')
    expect(get(mutate.mock.calls, [0, 0, 'dueTime'])).toBe(startOfLocalDay(dueDate.getTime(), getUserTimezone()))
  })

  it('clearDue packs dueTime null and clears Recurrence', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, dueTask)
    const values = assign({}, snapshotValues, { recurrenceRrule: 'FREQ=DAILY' })
    persist.note({ formValues: values, hasDueDate: true })
    const applied = await persist.clearDue(values, ownerRole)
    expect(applied.view.hasDueDate).toBe(false)
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 'task_1',
        dueTime: null,
        recurrence: null,
      }),
    )
  })

  it('share error without cached delegate blocks owner payload', async () => {
    const persist = createTaskEditPersist(errorUnknownRole, persistPorts())
    absorbOpened(persist, seriesTask)
    const afterError = await persist.share({ shareRole: errorUnknownRole, status: 'error' })
    expect(afterError.view.saveMode).toEqual({ blockOwnerPayloadAutosave: true, isDelegateEdit: false })
  })

  it('blocked owner payload saves delegate-safe fields and keeps owner-only dirty', async () => {
    const mutate = vi.fn(async () => ({ title: 'Normalized', tagIds: ['tag_new'] }))
    const persist = createTaskEditPersist(pendingRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    const mixed = assign({}, editedFrom(snapshotValues), { title: 'Changed' })
    persist.note({ formValues: mixed, hasDueDate: false })
    const applied = await persist.save(mixed)
    expect(applied.outcome).toBe('partial_saved')
    expect(applied.patches).toEqual({ title: 'Normalized', tagIds: ['tag_new'] })
    expect(mutate).toHaveBeenCalledWith({
      taskId: 'task_1',
      title: 'Changed',
      description: 'Body',
      tagIds: ['tag_1'],
      dueTime: null,
    })
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('priority')
    expect(persist.view({ formValues: mixed, hasDueDate: false }).isDirty).toBe(true)
    const restored = persist.discard()
    expect(restored.restore?.formValues.title).toBe('Normalized')
    expect(restored.restore?.formValues.priority).toBe(Priority.Neutral)
    expect(restored.restore?.formValues.teamId).toBe('team_1')
    expect(restored.restore?.formValues.recurrenceRrule).toBeNull()
  })

  it('blocked owner payload does not save owner-only changes', async () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(errorUnknownRole, ports)
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({ shareRole: errorUnknownRole, status: 'error' })
    const ownerOnly = assign({}, snapshotValues, { priority: Priority.High })
    persist.note({ formValues: ownerOnly, hasDueDate: false })
    const applied = await persist.save(ownerOnly)
    expect(applied.outcome).toBe('blocked')
    expect(ports.mutate).not.toHaveBeenCalled()
  })

  it('delegate save packs dueTime without owner fields', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(delegateRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({
      shareRole: delegateRole,
      status: 'success',
      canDelegateEdit: true,
    })
    const dueDate = new Date('2026-04-01T00:00:00')
    const dueTime = new Date('2026-01-01T09:30:00')
    const values = assign({}, snapshotValues, { title: 'Edited', dueDate, dueTime })
    persist.note({ formValues: values, hasDueDate: true })
    const applied = await persist.save(values)
    expect(applied.outcome).toBe('saved')
    expect(mutate).toHaveBeenCalledWith({
      taskId: 'task_1',
      title: 'Edited',
      description: 'Body',
      tagIds: ['tag_1'],
      dueTime: new Date('2026-04-01T09:30:00').getTime(),
    })
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('priority')
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('teamId')
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('recurrence')
  })

  it('save on a Virtual occurrence reports the same error as any other failed save', async () => {
    const persist = createTaskEditPersist(
      ownerRole,
      persistPorts({
        mutate: vi.fn(async () => {
          throw new Error('scope save failed')
        }),
      }),
    )
    const snapshotValues = absorbOpened(persist, virtualTask)
    const values = editedFrom(snapshotValues)
    persist.note({ formValues: values, hasDueDate: true })
    const saved = await persist.save(values)
    expect(saved.outcome).toBe('error')
    expect(saved.error).toBeInstanceOf(Error)
  })

  it('schedules autosave only for delegate-safe dirty while share is pending', async () => {
    const titlePorts = persistPorts()
    const titlePersist = createTaskEditPersist(pendingRole, titlePorts)
    const titleValues = absorbOpened(titlePersist, seriesTask)
    await titlePersist.share({ shareRole: pendingRole, status: 'pending' })
    titlePersist.note({ formValues: assign({}, titleValues, { title: 'Changed' }), hasDueDate: false })
    expect(titlePorts.trigger).toHaveBeenCalled()

    const ownerPorts = persistPorts()
    const ownerPersist = createTaskEditPersist(pendingRole, ownerPorts)
    const ownerValues = absorbOpened(ownerPersist, seriesTask)
    await ownerPersist.share({ shareRole: pendingRole, status: 'pending' })
    ownerPersist.note({
      formValues: assign({}, ownerValues, { priority: Priority.High }),
      hasDueDate: false,
    })
    expect(ownerPorts.trigger).not.toHaveBeenCalled()
  })

  it('flush on a dirty Virtual occurrence writes without asking for scope', async () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const snapshotValues = absorbOpened(persist, virtualTask)
    const dirty = { formValues: editedFrom(snapshotValues), hasDueDate: true }
    persist.note(dirty)
    const flushed = await persist.flush(dirty)
    expect(flushed.flushResult).toBe('flushed')
    expect(flushed.view.needsScopeDecision).toBe(false)
    expect(ports.mutate).toHaveBeenCalled()
    expect(get(ports.mutate.mock.calls, [0, 0])).not.toHaveProperty('occurrenceDueTime')
  })

  it('flush on a Series head with Recurrence writes without asking for scope', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesRecurringTask)
    const dirty = { formValues: editedFrom(snapshotValues), hasDueDate: true }
    persist.note(dirty)
    const flushed = await persist.flush(dirty)
    expect(flushed.flushResult).toBe('flushed')
    expect(flushed.view.needsScopeDecision).toBe(false)
    expect(mutate).toHaveBeenCalled()
  })

  it('flush is a noop when the form is clean', async () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const snapshotValues = absorbOpened(persist, seriesTask)
    const flushed = await persist.flush({ formValues: snapshotValues, hasDueDate: false })
    expect(flushed.flushResult).toBe('noop')
    expect(ports.mutate).not.toHaveBeenCalled()
  })

  it('flush maps owner save failure to save_error', async () => {
    const persist = createTaskEditPersist(
      ownerRole,
      persistPorts({
        mutate: vi.fn(async () => {
          throw new Error('flush failed')
        }),
      }),
    )
    const snapshotValues = absorbOpened(persist, seriesTask)
    const dirty = { formValues: editedFrom(snapshotValues), hasDueDate: false }
    persist.note(dirty)
    const flushed = await persist.flush(dirty)
    expect(flushed.flushResult).toBe('save_error')
  })

  it('flush writes delegate-safe fields while share is pending', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(pendingRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    const titleOnly = { formValues: assign({}, snapshotValues, { title: 'Changed' }), hasDueDate: false }
    persist.note(titleOnly)
    const flushed = await persist.flush(titleOnly)
    expect(flushed.flushResult).toBe('flushed')
    expect(mutate).toHaveBeenCalledWith({
      taskId: 'task_1',
      title: 'Changed',
      description: 'Body',
      tagIds: ['tag_1'],
      dueTime: null,
    })
  })

  it('flush confirms partial delegate-safe leave while owner-only fields stay dirty', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(pendingRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    const mixed = {
      formValues: assign({}, snapshotValues, { title: 'Changed', priority: Priority.High }),
      hasDueDate: false,
    }
    persist.note(mixed)
    const flushed = await persist.flush(mixed)
    expect(flushed.flushResult).toBe('partial_flushed_needs_confirm')
    expect(mutate).toHaveBeenCalled()
  })

  it('flush treats delegate-safe save failure as partial confirm', async () => {
    const persist = createTaskEditPersist(
      pendingRole,
      persistPorts({
        mutate: vi.fn(async () => {
          throw new Error('delegate flush failed')
        }),
      }),
    )
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    const titleOnly = { formValues: assign({}, snapshotValues, { title: 'Changed' }), hasDueDate: false }
    persist.note(titleOnly)
    const flushed = await persist.flush(titleOnly)
    expect(flushed.flushResult).toBe('partial_flushed_needs_confirm')
  })

  it('flush of a dirty Virtual occurrence does not ask for scope while owner payload is blocked', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(pendingRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, virtualTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    const dirty = { formValues: editedFrom(snapshotValues), hasDueDate: true }
    persist.note(dirty)
    const flushed = await persist.flush(dirty)
    expect(flushed.flushResult).not.toBe('scope_needed')
    expect(flushed.view.needsScopeDecision).toBe(false)
    expect(mutate).toHaveBeenCalled()
  })

  it('flush of a dirty Virtual occurrence as a delegate does not ask for scope', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(delegateRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, virtualTask)
    await persist.share({
      shareRole: delegateRole,
      status: 'success',
      canDelegateEdit: true,
    })
    const dirty = { formValues: editedFrom(snapshotValues), hasDueDate: true }
    persist.note(dirty)
    const flushed = await persist.flush(dirty)
    expect(flushed.flushResult).not.toBe('scope_needed')
    expect(mutate).toHaveBeenCalled()
  })

  it('clearDue still writes delegate-safe fields while share is pending', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createTaskEditPersist(pendingRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, dueTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    const applied = await persist.clearDue(snapshotValues, pendingRole)
    expect(applied.view.hasDueDate).toBe(false)
    expect(mutate).toHaveBeenCalled()
  })

  it('classifies delegate-safe vs owner-only dirty fields on flush', async () => {
    const rows = [
      { patch: { title: 'Changed' }, flushResult: 'flushed' },
      { patch: { description: 'Other' }, flushResult: 'flushed' },
      { patch: { tagIds: ['tag_2'] }, flushResult: 'flushed' },
      { patch: { priority: Priority.High }, flushResult: 'deferred' },
      { patch: { teamId: 'team_2' }, flushResult: 'deferred' },
      { patch: { recurrenceRrule: 'FREQ=DAILY' }, flushResult: 'deferred' },
    ]
    await Promise.all(
      map(rows, async ({ patch, flushResult }) => {
        const persist = createTaskEditPersist(pendingRole, persistPorts())
        const snapshotValues = absorbOpened(persist, seriesTask)
        await persist.share({ shareRole: pendingRole, status: 'pending' })
        const current = { formValues: assign({}, snapshotValues, patch), hasDueDate: false }
        persist.note(current)
        const flushed = await persist.flush(current)
        expect(flushed.flushResult).toBe(flushResult)
      }),
    )

    const duePersist = createTaskEditPersist(pendingRole, persistPorts())
    const dueValues = absorbOpened(duePersist, seriesTask)
    await duePersist.share({ shareRole: pendingRole, status: 'pending' })
    const dueCurrent = { formValues: dueValues, hasDueDate: true }
    duePersist.note(dueCurrent)
    expect((await duePersist.flush(dueCurrent)).flushResult).toBe('flushed')
  })
})

describe('task edit persist leave (ported host edges)', () => {
  it('does not resume blocked leave when queued flush settles with an error', async () => {
    const navigateAway = vi.fn()
    const persist = createTaskEditPersist(
      pendingRole,
      persistPorts({
        mutate: vi.fn(async () => {
          throw new Error('queued save failed')
        }),
      }),
    )
    const snapshotValues = absorbOpened(persist, seriesTask)
    await persist.share({ shareRole: pendingRole, status: 'pending' })
    persist.note({ formValues: assign({}, snapshotValues, { priority: Priority.High }), hasDueDate: false })
    const stop = persist.bindLeave(bindLeavePorts({ navigateAway, now: 1_000 }))
    await persist.attemptLeave()
    expect(navigateAway).not.toHaveBeenCalled()

    await persist.share({
      shareRole: ownerRole,
      status: 'success',
      canDelegateEdit: false,
    })
    await Promise.resolve()
    expect(navigateAway).not.toHaveBeenCalled()
    stop()
  })

  it('allows beforeRemove after leave has already started navigating', async () => {
    const preventDefault = vi.fn()
    const resume = vi.fn()
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    const stop = persist.bindLeave(bindLeavePorts())
    expect(await persist.attemptLeave()).toBe(true)
    persist.beforeRemove({ actionType: 'GO_BACK', preventDefault, resume })
    expect(preventDefault).not.toHaveBeenCalled()
    expect(resume).not.toHaveBeenCalled()
    stop()
  })

  it('prevents beforeRemove during flush without starting another leave', async () => {
    let release!: () => void
    const adapters = persistPorts({
      mutate: vi.fn(
        () =>
          new Promise<null>((resolve) => {
            release = () => resolve(null)
          }),
      ),
    })
    const preventDefault = vi.fn()
    const resume = vi.fn()
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    const stop = persist.bindLeave(bindLeavePorts())
    const leaving = persist.attemptLeave()
    await Promise.resolve()
    persist.beforeRemove({ actionType: 'GO_BACK', preventDefault, resume })
    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(resume).not.toHaveBeenCalled()
    expect(adapters.mutate).toHaveBeenCalledTimes(1)
    release()
    expect(await leaving).toBe(true)
    stop()
  })

  it('skips Recurrence discard when leave is not bound', async () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const result = await persist.discardRecurrence()
    expect(result).toEqual({ skipped: true })
  })
})

describe('task edit persist formSync and setHasDueDate', () => {
  it('opened apply resets the form through formSync', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const applied = persist.opened(dueTask)
    expect(applied.formSync).toEqual({ kind: 'reset', values: applied.formValues })
    expect(applied.view.hasDueDate).toBe(true)
  })

  it('save apply patches the form through formSync', async () => {
    const persist = createTaskEditPersist(
      ownerRole,
      persistPorts({
        mutate: vi.fn(async () => ({ title: 'Normalized', tagIds: ['tag_new'] })),
      }),
    )
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    const applied = await persist.save(editedFrom(snapshotValues))
    expect(applied.formSync).toEqual({ kind: 'patch', values: { title: 'Normalized', tagIds: ['tag_new'] } })
  })

  it('setHasDueDate(true) notes hasDueDate without clearing Recurrence', async () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: snapshotValues, hasDueDate: false })
    const applied = await persist.setHasDueDate(true, snapshotValues, ownerRole)
    expect(applied.view.hasDueDate).toBe(true)
    expect(ports.mutate).not.toHaveBeenCalled()
  })

  it('setHasDueDate(false) clears Recurrence and formSync resets rrule', async () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const snapshotValues = absorbOpened(persist, dueTask)
    const values = assign({}, snapshotValues, { recurrenceRrule: 'FREQ=DAILY' })
    persist.note({ formValues: values, hasDueDate: true })
    const applied = await persist.setHasDueDate(false, values, ownerRole)
    expect(applied.view.hasDueDate).toBe(false)
    expect(applied.formSync).toEqual({
      kind: 'reset',
      values: expect.objectContaining({ recurrenceRrule: null }),
    })
    expect(ports.mutate).toHaveBeenCalled()
  })

  it('discard formSync resets to restore values', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const snapshotValues = absorbOpened(persist, virtualTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    const applied = persist.discard()
    expect(applied.formSync).toEqual({
      kind: 'reset',
      values: snapshotValues,
    })
  })
})

describe('createTaskEditPersist live field patch', () => {
  it('patches clean title and description, and leaves a dirty title on the next live edit', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const snapshotValues = absorbOpened(persist, seriesTask)

    const clean = persist.opened(assign({}, seriesTask, { title: 'Server title', description: 'Server body' }))
    expect(clean.formSync).toEqual({
      kind: 'patch',
      values: { title: 'Server title', description: 'Server body' },
    })
    expect(persist.view().isDirty).toBe(false)

    persist.note({
      formValues: assign({}, snapshotValues, { title: 'Edited', description: 'Server body' }),
      hasDueDate: false,
    })
    const next = persist.opened(assign({}, seriesTask, { title: 'Newer', description: 'Newer body' }))
    expect(next.formSync).toEqual({ kind: 'patch', values: { description: 'Newer body' } })
    expect(persist.view().isDirty).toBe(true)
    expect(persist.discard().restore?.formValues.title).toBe('Server title')
    expect(persist.discard().restore?.formValues.description).toBe('Newer body')
  })

  it('does not patch a live reopen that still matches the snapshot', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    absorbOpened(persist, seriesTask)
    const again = persist.opened(seriesTask)
    expect(again.formSync).toBeUndefined()
    expect(persist.view().isDirty).toBe(false)
  })
})

const formAfterSync = (
  current: TaskFormValues,
  applied: { formSync?: { values?: Partial<TaskFormValues> } },
): TaskFormValues => {
  const values = get(applied, ['formSync', 'values'])
  if (!values) return current
  return assign({}, current, values)
}

describe('createTaskEditPersist save in flight', () => {
  const milkEditTask: TaskEditPersistOpenedTask = assign({}, seriesTask, { title: 'Milk' })

  const deferredMutate = (followUp: { title: string; tagIds: string[] }) => {
    let resolveSave: (value: { title: string; tagIds?: string[] } | null) => void = () => undefined
    let calls = 0
    const mutate = vi.fn(() => {
      calls += 1
      if (calls === 1) {
        return new Promise<{ title: string; tagIds?: string[] } | null>((resolve) => {
          resolveSave = resolve
        })
      }
      return Promise.resolve(followUp)
    })
    return { mutate, resolve: (value: { title: string; tagIds?: string[] } | null) => resolveSave(value) }
  }

  it('keeps a collaborator title that arrives while a save is in flight, and its later edits', async () => {
    const { mutate, resolve } = deferredMutate({ title: 'Oat milk', tagIds: ['tag_1'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, milkEditTask)
    const blurred = assign({}, snapshotValues, { description: 'Added a note' })
    const saving = persist.save(blurred)

    const arrived = persist.opened(assign({}, milkEditTask, { title: 'Oat milk' }))
    expect(arrived.formSync).toEqual({ kind: 'patch', values: { title: 'Oat milk' } })
    let onScreen = formAfterSync(blurred, arrived)
    persist.note({ formValues: onScreen, hasDueDate: false })

    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    const saved = await saving
    onScreen = formAfterSync(onScreen, saved)
    persist.note({ formValues: onScreen, hasDueDate: false })

    expect(onScreen.title).toBe('Oat milk')
    expect(get(saved.formSync, ['values', 'title'])).toBeUndefined()
    expect(persist.view().isDirty).toBe(false)
    expect(mutate).toHaveBeenCalledTimes(1)

    const later = persist.opened(assign({}, milkEditTask, { title: 'Soy milk', description: 'Added a note' }))
    expect(later.formSync).toEqual({ kind: 'patch', values: { title: 'Soy milk' } })
  })

  it('keeps collaborator tags that arrive while a save is in flight', async () => {
    const { mutate, resolve } = deferredMutate({ title: 'Milk', tagIds: ['tag_oats'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, milkEditTask)
    const blurred = assign({}, snapshotValues, { description: 'Added a note' })
    const saving = persist.save(blurred)

    const arrived = persist.opened(assign({}, milkEditTask, { tagIds: ['tag_oats'] }))
    let onScreen = formAfterSync(blurred, arrived)
    persist.note({ formValues: onScreen, hasDueDate: false })

    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    const saved = await saving
    onScreen = formAfterSync(onScreen, saved)
    persist.note({ formValues: onScreen, hasDueDate: false })

    expect(onScreen.tagIds).toEqual(['tag_oats'])
    expect(get(saved.formSync, ['values', 'tagIds'])).toBeUndefined()
    expect(persist.view().isDirty).toBe(false)
  })

  it('still saves your own edit to a field a collaborator changed mid-save', async () => {
    const { mutate, resolve } = deferredMutate({ title: 'Almond milk', tagIds: ['tag_1'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, milkEditTask)
    const blurred = assign({}, snapshotValues, { description: 'Added a note' })
    const saving = persist.save(blurred)

    const arrived = persist.opened(assign({}, milkEditTask, { title: 'Oat milk' }))
    const onScreen = assign({}, formAfterSync(blurred, arrived), { title: 'Almond milk' })
    persist.note({ formValues: onScreen, hasDueDate: false })

    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    const saved = await saving
    expect(get(saved.formSync, ['values', 'title'])).toBeUndefined()
    persist.note({ formValues: onScreen, hasDueDate: false })
    expect(persist.view().isDirty).toBe(true)

    await persist.save(onScreen)
    expect(mutate).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Almond milk' }))
  })

  it('keeps taking due dates after a collaborator sets one while a save is in flight', async () => {
    const { mutate, resolve } = deferredMutate({ title: 'Milk', tagIds: ['tag_1'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, milkEditTask)
    const blurred = assign({}, snapshotValues, { description: 'Added a note' })
    const saving = persist.save(blurred)

    const arrived = persist.opened(assign({}, milkEditTask, { dueTime: occurrenceDueTime }))
    expect(arrived.view.hasDueDate).toBe(true)
    let onScreen = formAfterSync(blurred, arrived)
    persist.note({ formValues: onScreen, hasDueDate: true })

    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    onScreen = formAfterSync(onScreen, await saving)
    persist.note({ formValues: onScreen, hasDueDate: true })
    expect(persist.view().isDirty).toBe(false)

    const later = persist.opened(
      assign({}, milkEditTask, { description: 'Added a note', dueTime: occurrenceDueTime + 86_400_000 }),
    )
    expect(later.formSync?.kind).toBe('patch')
  })

  it('keeps a collaborator title that arrives while you clear the due date', async () => {
    const dueMilk = assign({}, milkEditTask, { dueTime: occurrenceDueTime })
    const { mutate, resolve } = deferredMutate({ title: 'Milk', tagIds: ['tag_1'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, dueMilk)
    const clearing = persist.clearDue(snapshotValues, ownerRole)

    const arrived = persist.opened(assign({}, dueMilk, { title: 'Oat milk' }))
    expect(arrived.formSync).toEqual({ kind: 'patch', values: { title: 'Oat milk' } })

    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    const cleared = await clearing
    expect(get(cleared.formSync, ['values', 'title'])).toBe('Oat milk')
    const onScreen = cleared.formSync?.values as TaskFormValues
    persist.note({ formValues: onScreen, hasDueDate: false })
    expect(persist.view().isDirty).toBe(false)

    const later = persist.opened(assign({}, milkEditTask, { title: 'Soy milk' }))
    expect(get(later.formSync, ['values', 'title'])).toBe('Soy milk')
  })

  it('keeps your newer title when a second save overlaps a collaborator edit', async () => {
    const { mutate, resolve } = deferredMutate({ title: 'Almond milk', tagIds: ['tag_1'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, milkEditTask)
    const blurred = assign({}, snapshotValues, { description: 'Added a note' })
    const first = persist.save(blurred)

    const arrived = persist.opened(assign({}, milkEditTask, { title: 'Oat milk' }))
    const typed = assign({}, formAfterSync(blurred, arrived), { title: 'Almond milk' })
    persist.note({ formValues: typed, hasDueDate: false })
    await persist.save(typed)
    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    await first
    persist.note({ formValues: typed, hasDueDate: false })
    expect(persist.view().isDirty).toBe(false)

    const later = persist.opened(assign({}, milkEditTask, { title: 'Soy milk', description: 'Added a note' }))
    expect(get(later.formSync, ['values', 'title'])).toBe('Soy milk')
  })

  it('applies a save reply after a share update that saved nothing', async () => {
    const { mutate, resolve } = deferredMutate({ title: 'Milk', tagIds: ['tag_1'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, milkEditTask)
    const blurred = assign({}, snapshotValues, { description: 'Added a note' })
    const saving = persist.save(blurred)

    await persist.share({ shareRole: ownerRole, status: 'success' })
    expect(mutate).toHaveBeenCalledTimes(1)
    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    await saving
    persist.note({ formValues: blurred, hasDueDate: false })
    expect(persist.view().isDirty).toBe(false)
  })

  it('drops a save reply that returns after another Task opened', async () => {
    const { mutate, resolve } = deferredMutate({ title: 'Bread', tagIds: ['tag_1'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, milkEditTask)
    const saving = persist.save(assign({}, snapshotValues, { description: 'Added a note' }))

    const bread = absorbOpened(persist, assign({}, milkEditTask, { _id: 'task_2', title: 'Bread' }))
    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    const saved = await saving
    expect(saved.formSync).toBeUndefined()

    const sliced = assign({}, bread, { description: 'Sliced' })
    persist.note({ formValues: sliced, hasDueDate: false })
    await persist.save(sliced)
    expect(mutate).toHaveBeenLastCalledWith(expect.objectContaining({ taskId: 'task_2', title: 'Bread' }))
  })

  it('keeps a title you type while a save is in flight', async () => {
    const { mutate, resolve } = deferredMutate({ title: 'Oat milk', tagIds: ['tag_1'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, milkEditTask)
    const blurred = assign({}, snapshotValues, { description: 'Added a note' })
    const saving = persist.save(blurred)

    const typed = assign({}, blurred, { title: 'Oat milk' })
    persist.note({ formValues: typed, hasDueDate: false })
    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    const saved = await saving
    expect(get(saved.formSync, ['values', 'title'])).toBeUndefined()
    persist.note({ formValues: typed, hasDueDate: false })
    expect(persist.view().isDirty).toBe(true)
  })

  it("keeps a newer save's cleaned title when a due-date clear replies after it", async () => {
    const dueMilk = assign({}, milkEditTask, { dueTime: occurrenceDueTime })
    const { mutate, resolve } = deferredMutate({ title: 'Buy milk', tagIds: ['tag_work'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, dueMilk)
    const clearing = persist.clearDue(snapshotValues, ownerRole)

    const typed = assign({}, snapshotValues, { title: 'Buy milk #Work', recurrenceRrule: null })
    persist.note({ formValues: typed, hasDueDate: false })
    const saved = await persist.save(typed)
    const onScreen = formAfterSync(typed, saved)
    persist.note({ formValues: onScreen, hasDueDate: false })
    expect(onScreen).toEqual(expect.objectContaining({ title: 'Buy milk', tagIds: ['tag_work'] }))

    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    const cleared = await clearing
    expect(cleared.formSync).toEqual({ kind: 'patch', values: { recurrenceRrule: null } })
    expect(persist.view().isDirty).toBe(false)

    const later = persist.opened(assign({}, milkEditTask, { title: 'Soy milk', tagIds: ['tag_work'] }))
    expect(get(later.formSync, ['values', 'title'])).toBe('Soy milk')
  })

  it('saves a new date after a repeat clear replies behind a newer save', async () => {
    const { mutate, resolve } = deferredMutate({ title: 'Buy milk', tagIds: ['tag_1'] })
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, seriesRecurringDueTask)
    const clearing = persist.clearDue(snapshotValues, ownerRole)

    const typed = assign({}, snapshotValues, { title: 'Buy milk' })
    persist.note({ formValues: typed, hasDueDate: true })
    expect((await persist.save(typed)).outcome).toBe('saved')
    resolve(null)
    await clearing

    const dated = assign({}, typed, { dueDate: new Date('2026-04-01T00:00:00'), recurrenceRrule: null })
    persist.note({ formValues: dated, hasDueDate: true })
    const saved = await persist.save(dated)
    expect(saved.outcome).not.toBe('blocked')
    expect(mutate).toHaveBeenCalledTimes(3)
  })

  it('keeps the cleaned title from a due-date clear reply', async () => {
    const dueMilk = assign({}, milkEditTask, { dueTime: occurrenceDueTime })
    const mutate = vi.fn(async () => ({ title: 'Buy milk', tagIds: ['tag_work'] }))
    const persist = createTaskEditPersist(ownerRole, persistPorts({ mutate }))
    const snapshotValues = absorbOpened(persist, dueMilk)
    const typed = assign({}, snapshotValues, { title: 'Buy milk #Work' })
    persist.note({ formValues: typed, hasDueDate: true })
    const cleared = await persist.clearDue(typed, ownerRole)
    expect(cleared.formSync?.values).toEqual(expect.objectContaining({ title: 'Buy milk', tagIds: ['tag_work'] }))
  })

  it('keeps taking live updates after a collaborator edit lands during a background autosave', async () => {
    const { mutate, resolve } = deferredMutate({ title: 'Oat milk', tagIds: ['tag_1'] })
    let runScheduled: () => void = () => undefined
    const ports = assign(persistPorts({ mutate }), {
      createSchedule: (run: () => void) => {
        runScheduled = run
        return { trigger: vi.fn(), cancel: vi.fn() }
      },
    })
    const persist = createTaskEditPersist(ownerRole, ports)
    const snapshotValues = absorbOpened(persist, milkEditTask)
    const typed = assign({}, snapshotValues, { description: 'Added a note' })
    persist.note({ formValues: typed, hasDueDate: false })
    runScheduled()

    const arrived = persist.opened(assign({}, milkEditTask, { title: 'Oat milk' }))
    const onScreen = formAfterSync(typed, arrived)
    resolve({ title: 'Milk', tagIds: ['tag_1'] })
    await vi.waitFor(() => expect(persist.view({ formValues: onScreen, hasDueDate: false }).isDirty).toBe(false))

    const later = persist.opened(assign({}, milkEditTask, { title: 'Soy milk', description: 'Added a note' }))
    expect(later.formSync).toEqual({ kind: 'patch', values: { title: 'Soy milk' } })
  })
})

describe('createTaskEditPersist opened absorb', () => {
  it('same-id reopen / live patch does not reset dirty formValues', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })
    expect(persist.view().isDirty).toBe(true)

    const patched = persist.opened(assign({}, seriesTask, { title: 'Server title' }))
    expect(get(patched, 'formSync')).toBeUndefined()
    expect(get(patched, 'formValues')).toBeUndefined()
    expect(persist.view().isDirty).toBe(true)
    expect(persist.discard().restore?.formValues.title).toBe('Original')
  })

  it('id change still full reset', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })

    const nextTask = assign({}, seriesTask, { _id: 'task_2', title: 'Other' })
    const applied = persist.opened(nextTask)
    expect(applied.formSync).toEqual({ kind: 'reset', values: applied.formValues })
    expect(applied.formValues?.title).toBe('Other')
    expect(persist.view().isDirty).toBe(false)
  })

  it('opened identity prefers domain id when leftover _id is absent', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const idOnly = { id: 'task_1', title: 'Original' }
    const snapshotValues = absorbOpened(persist, idOnly)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: false })

    const patched = persist.opened(assign({}, idOnly, { title: 'Server title' }))
    expect(get(patched, 'formSync')).toBeUndefined()
    expect(persist.view().isDirty).toBe(true)
  })

  it('Virtual occurrence identity is identity: same slot absorbs, other slot resets', () => {
    const persist = createTaskEditPersist(ownerRole, persistPorts())
    const snapshotValues = absorbOpened(persist, virtualTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(persist.view().isDirty).toBe(true)

    const sameSlotPatch = persist.opened(assign({}, virtualTask, { title: 'Server title' }))
    expect(get(sameSlotPatch, 'formSync')).toBeUndefined()
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(persist.view().isDirty).toBe(true)

    const otherSlot = occurrenceDueTime + 86_400_000
    const otherOccurrence = assign({}, virtualTask, {
      _id: occurrenceId({ kind: 'virtual', seriesRootId: 'task_1', slot: otherSlot }),
      title: 'Other slot',
    })
    const switched = persist.opened(otherOccurrence)
    expect(switched.formSync).toEqual({ kind: 'reset', values: switched.formValues })
    expect(switched.formValues?.title).toBe('Other slot')
    expect(persist.view().isDirty).toBe(false)
    expect(persist.view().isRecurrenceDirty).toBe(false)
  })
})

const titleTagCatalog = [
  { id: 'tag_work', title: 'Work' },
  { id: 'tag_leroy', title: 'Leroy' },
]

const milkTask: TaskEditPersistOpenedTask = {
  _id: 'task_1',
  title: 'Buy milk',
  description: 'Body',
  tagIds: ['tag_work'],
  priority: Priority.Neutral,
  teamId: 'team_1',
}

const milkHashedTask: TaskEditPersistOpenedTask = assign({}, milkTask, {
  title: 'Buy milk #Work',
})

const milkVirtualTask: TaskEditPersistOpenedTask = assign({}, milkTask, {
  _id: occurrenceId({ kind: 'virtual', seriesRootId: 'task_1', slot: occurrenceDueTime }),
  dueTime: occurrenceDueTime,
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
})

describe('task edit persist title→tagIds', () => {
  it('keeps previous tagIds when the noted title never had a hash token', async () => {
    const adapters = persistPorts()
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, milkTask)
    const applied = persist.note(
      { formValues: assign({}, snapshotValues, { title: 'Buy milk now', tagIds: [] }), hasDueDate: false },
      titleTagCatalog,
    )
    expect(applied.formSync).toEqual({ kind: 'patch', values: { tagIds: ['tag_work'] } })
    expect(applied.view.isDirty).toBe(true)
    persist.bindLeave(bindLeavePorts())
    await persist.attemptLeave()
    expect(adapters.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Buy milk now', tagIds: ['tag_work'] }),
    )
  })

  it('derives tagIds once the noted title has a hash token', async () => {
    const adapters = persistPorts()
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, milkTask)
    const applied = persist.note(
      {
        formValues: assign({}, snapshotValues, { title: 'Buy milk #Leroy' }),
        hasDueDate: false,
      },
      titleTagCatalog,
    )
    expect(applied.formSync).toEqual({ kind: 'patch', values: { tagIds: ['tag_leroy'] } })
    persist.bindLeave(bindLeavePorts())
    await persist.attemptLeave()
    expect(adapters.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Buy milk #Leroy', tagIds: ['tag_leroy'] }),
    )
  })

  it('clears tagIds when the last hash token is removed from the noted title', async () => {
    const adapters = persistPorts()
    const persist = createTaskEditPersist(ownerRole, adapters)
    const snapshotValues = absorbOpened(persist, milkHashedTask)
    const applied = persist.note(
      { formValues: assign({}, snapshotValues, { title: 'Buy milk' }), hasDueDate: false },
      titleTagCatalog,
    )
    expect(applied.formSync).toEqual({ kind: 'patch', values: { tagIds: [] } })
    persist.bindLeave(bindLeavePorts())
    await persist.attemptLeave()
    expect(adapters.mutate).toHaveBeenCalledWith(expect.objectContaining({ title: 'Buy milk', tagIds: [] }))
  })

  it('dirty Virtual occurrence sees one title+tagIds pair and writes on leave', async () => {
    const ports = persistPorts()
    const persist = createTaskEditPersist(ownerRole, ports)
    const snapshotValues = absorbOpened(persist, milkVirtualTask)
    const applied = persist.note(
      {
        formValues: assign({}, snapshotValues, { title: 'Buy milk #Leroy' }),
        hasDueDate: true,
      },
      titleTagCatalog,
    )
    expect(applied.formSync).toEqual({ kind: 'patch', values: { tagIds: ['tag_leroy'] } })
    expect(applied.view.isRecurrenceDirty).toBe(false)
    expect(applied.view.isDirty).toBe(true)
    persist.bindLeave(bindLeavePorts())
    await persist.attemptLeave()
    expect(ports.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Buy milk #Leroy', tagIds: ['tag_leroy'] }),
    )
    expect(get(ports.mutate.mock.calls, [0, 0])).not.toHaveProperty('occurrenceDueTime')
  })
})
