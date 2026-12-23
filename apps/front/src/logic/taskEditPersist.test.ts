import { assign, get } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import { Priority } from '@karine/types'
import { occurrenceId } from '@karine/types/series'
import type { TaskEditShareRole } from '@karine/task-logic/edit'
import { createWebTaskEditPersist } from './taskEditHost'
import type { TaskEditPersistOpenedTask, TaskFormValues } from '@karine/task-logic/persist'

const ownerRole: TaskEditShareRole = {
  isOwner: true,
  isDelegate: false,
  isShareChromeAvailable: true,
  isShareStatePending: false,
}

const occurrenceDueTime = 1_704_067_200_000

const virtualTask: TaskEditPersistOpenedTask = {
  _id: occurrenceId({ kind: 'virtual', seriesRootId: 'task_1', slot: occurrenceDueTime }),
  title: 'Standup',
  description: 'Notes',
  tagIds: ['tag-1'],
  priority: Priority.Neutral,
  teamId: 'team_1',
  dueTime: occurrenceDueTime,
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
}

const seriesTask: TaskEditPersistOpenedTask = {
  _id: 'task_1',
  title: 'Standup',
  description: 'Notes',
  tagIds: ['tag-1'],
  priority: Priority.Neutral,
  teamId: 'team_1',
  dueTime: occurrenceDueTime,
  recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
}

const editedFrom = (formValues: TaskFormValues): TaskFormValues =>
  assign({}, formValues, {
    title: 'Renamed standup',
    description: 'Notes',
    tagIds: ['tag-1'],
    priority: Priority.High,
    teamId: 'team_1',
  })

const absorbOpened = (persist: ReturnType<typeof createWebTaskEditPersist>, task: TaskEditPersistOpenedTask) => {
  const opened = persist.opened(task)
  const formValues = opened.formValues as TaskFormValues
  persist.note({ formValues, hasDueDate: get(opened, ['view', 'hasDueDate']) === true })
  return formValues
}

describe('web Task edit persist adapter', () => {
  it('leaves scheduling to blur/Enter — persist still writes on save', async () => {
    const mutate = vi.fn(async () => null)
    const web = createWebTaskEditPersist(ownerRole, mutate)
    const webValues = absorbOpened(web, seriesTask)
    web.note({ formValues: editedFrom(webValues), hasDueDate: true })
    expect(web.view().isDirty).toBe(true)
    expect(web.view().isRecurrenceDirty).toBe(false)
    expect(mutate).not.toHaveBeenCalled()
    await web.save(editedFrom(webValues))
    expect(mutate).toHaveBeenCalled()
  })
})

describe('createTaskEditPersist', () => {
  it('a clean Virtual occurrence is not Recurrence-dirty', () => {
    const persist = createWebTaskEditPersist(
      ownerRole,
      vi.fn(async () => null),
    )
    absorbOpened(persist, virtualTask)
    expect(persist.view().isRecurrenceDirty).toBe(false)
  })

  it('a field change on a Virtual occurrence is not Recurrence-dirty', () => {
    const persist = createWebTaskEditPersist(
      ownerRole,
      vi.fn(async () => null),
    )
    const snapshotValues = absorbOpened(persist, virtualTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(persist.view().isDirty).toBe(true)
  })

  it('Recurrence-dirty stays unused for Virtual occurrence field persist', () => {
    const persist = createWebTaskEditPersist(
      ownerRole,
      vi.fn(async () => null),
    )
    const snapshotValues = absorbOpened(persist, virtualTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    expect(persist.view().isRecurrenceDirty).toBe(false)
    persist.note({ formValues: snapshotValues, hasDueDate: true })
    expect(persist.view().isRecurrenceDirty).toBe(false)
  })

  it('a Series head field change is not Recurrence-dirty', () => {
    const persist = createWebTaskEditPersist(
      ownerRole,
      vi.fn(async () => null),
    )
    const snapshotValues = absorbOpened(persist, seriesTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(persist.view().isDirty).toBe(true)
  })

  it('Discard reverts Recurrence-dirty with no write', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createWebTaskEditPersist(ownerRole, mutate)
    const snapshotValues = absorbOpened(persist, virtualTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    const presentConfirm = vi.fn(async () => true)
    const navigateAway = vi.fn()
    persist.bindLeave({
      navigateAway,
      presentAlert: vi.fn(),
      presentConfirm,
    })

    const result = await persist.discardRecurrence()

    expect(presentConfirm).toHaveBeenCalledWith({
      title: 'Discard changes?',
      body: 'This occurrence will not be updated.',
      buttons: [
        { text: 'Cancel', style: 'cancel', role: 'cancel' },
        { text: 'Discard', style: 'destructive', role: 'confirm' },
      ],
    })
    expect(result).toEqual({ discarded: true })
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(mutate).not.toHaveBeenCalled()
    expect(navigateAway).toHaveBeenCalledTimes(1)
  })

  it('cancelled Discard leaves Recurrence-dirty and does not write', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createWebTaskEditPersist(ownerRole, mutate)
    const snapshotValues = absorbOpened(persist, virtualTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })
    const navigateAway = vi.fn()
    persist.bindLeave({
      navigateAway,
      presentAlert: vi.fn(),
      presentConfirm: async () => false,
    })

    const result = await persist.discardRecurrence()

    expect(result).toEqual({ skipped: true })
    expect(persist.view().isRecurrenceDirty).toBe(false)
    expect(persist.view().isDirty).toBe(true)
    expect(mutate).not.toHaveBeenCalled()
    expect(navigateAway).not.toHaveBeenCalled()
  })

  it('save on a dirty Virtual occurrence writes the live Series without Recurrence edit scope', async () => {
    const mutate = vi.fn(async () => null)
    const persist = createWebTaskEditPersist(ownerRole, mutate)
    const snapshotValues = absorbOpened(persist, virtualTask)
    persist.note({ formValues: editedFrom(snapshotValues), hasDueDate: true })

    const saved = await persist.save(editedFrom(snapshotValues))

    expect(saved.view.needsScopeDecision).toBe(false)
    expect(saved.view.isRecurrenceDirty).toBe(false)
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('occurrenceDueTime')
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('updateAllNext')
  })
})
