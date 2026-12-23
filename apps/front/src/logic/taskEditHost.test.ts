import { assign, get } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import { Priority } from '@karine/types'
import { occurrenceId } from '@karine/types/series'
import type { TaskEditPersistOpenedTask, TaskFormValues } from '@karine/task-logic/persist'
import {
  createTaskEditWebHost,
  createWebTaskEditPersist,
  type TaskEditWebHostClosePorts,
  type TaskEditWebHostImagePorts,
  type TaskEditWebHostOptions,
} from './taskEditHost'

const emptyForm = (): TaskFormValues => ({
  title: '',
  description: '',
  tagIds: [],
  priority: Priority.Neutral,
  teamId: '',
  dueDate: new Date(2026, 0, 1),
  dueTime: new Date(2026, 0, 1),
  recurrenceRrule: null,
})

const memoryForm = (initial: TaskFormValues = emptyForm()) => {
  let values = initial
  return {
    snapshot: () => values,
    reset: (next: TaskFormValues) => {
      values = next
    },
    patch: (next: Partial<TaskFormValues>) => {
      values = assign({}, values, next)
    },
  }
}

const memoryClose = (overrides: Partial<TaskEditWebHostClosePorts> = {}): TaskEditWebHostClosePorts =>
  assign(
    {
      push: vi.fn(),
      back: vi.fn(),
      historyBackRouteName: () => undefined as string | undefined,
      getContext: () => ({ orgId: 'org_1' }),
    },
    overrides,
  )

const memoryImage = (overrides: Partial<TaskEditWebHostImagePorts> = {}): TaskEditWebHostImagePorts =>
  assign(
    {
      generateUploadUrl: vi.fn(async () => 'https://upload.example'),
      postFile: vi.fn(async () => ({ storageId: 'kg_1' })),
      registerAttachment: vi.fn(async () => undefined),
      addAttachments: vi.fn(async () => undefined),
      registerTaskImage: vi.fn(async () => undefined),
      setTaskImage: vi.fn(async () => undefined),
      createObjectURL: vi.fn(() => 'blob:preview'),
      revokeObjectURL: vi.fn(),
      recordExport: vi.fn(async () => undefined),
      download: vi.fn(async () => ({ result: 'blob' as const })),
      removeAttachment: vi.fn(async () => undefined),
      clearTaskImage: vi.fn(async () => undefined),
      openViewer: vi.fn(),
    },
    overrides,
  )

const createHost = (overrides: Partial<TaskEditWebHostOptions> = {}) => {
  const options: TaskEditWebHostOptions = assign(
    {
      persist: createWebTaskEditPersist(undefined, async () => null),
      form: memoryForm(),
      close: memoryClose(),
      present: {
        toast: vi.fn(),
        alert: vi.fn(),
        confirm: vi.fn(async () => false),
        notify: vi.fn(),
      },
      placeMembership: vi.fn(async () => undefined),
      image: memoryImage(),
      getTaskId: () => 'task_1',
      getBaseTaskId: () => 'task_1',
      getIsRecipientDelegate: () => false,
      getImageState: () => ({ storageId: undefined, url: undefined, attachments: [] }),
    },
    overrides,
  )
  return { host: createTaskEditWebHost(options), options }
}

describe('createTaskEditWebHost close', () => {
  it('closes an org edit route onto the matching list via resolveOrgTaskListRouteName', () => {
    const close = memoryClose()
    const { host } = createHost({ close })

    host.close({
      currentRouteName: 'org-tasks-today-edit-task',
      isOrgScoped: true,
      orgId: 'org_1',
    })

    expect(close.push).toHaveBeenCalledWith({
      name: 'org-tasks-today',
      params: { orgId: 'org_1' },
    })
    expect(close.back).not.toHaveBeenCalled()
  })

  it('keeps tagId when closing a tag edit route', () => {
    const close = memoryClose()
    const { host } = createHost({ close })

    host.close({
      currentRouteName: 'org-tasks-tag-edit-task',
      isOrgScoped: true,
      orgId: 'org_1',
      tagId: 'tag_work',
    })

    expect(close.push).toHaveBeenCalledWith({
      name: 'org-tasks-tag',
      params: { orgId: 'org_1', tagId: 'tag_work' },
    })
  })

  it('falls back to inbox when the org edit route is unknown', () => {
    const close = memoryClose()
    const { host } = createHost({ close })

    host.close({
      currentRouteName: 'unknown-route',
      isOrgScoped: true,
      orgId: 'org_1',
    })

    expect(close.push).toHaveBeenCalledWith({
      name: 'org-tasks-inbox',
      params: { orgId: 'org_1' },
    })
  })

  it('uses browser back when the previous route is a Task list', () => {
    const close = memoryClose({ historyBackRouteName: () => 'org-tasks-inbox' })
    const { host } = createHost({ close })

    host.close({
      currentRouteName: 'org-tasks-inbox-edit-task',
      isOrgScoped: true,
      orgId: 'org_1',
    })

    expect(close.back).toHaveBeenCalled()
    expect(close.push).not.toHaveBeenCalled()
  })

  it('closes dashboard edit onto dashboard', () => {
    const close = memoryClose()
    const { host } = createHost({ close })

    host.close({ isDashboard: true, orgId: 'org_1' })

    expect(close.push).toHaveBeenCalledWith({
      name: 'dashboard',
      params: { orgId: 'org_1' },
    })
  })
})

describe('createTaskEditWebHost place', () => {
  it('toasts Task placed on list and dismisses after a successful place', async () => {
    const placeMembership = vi.fn(async () => undefined)
    const present = {
      toast: vi.fn(),
      alert: vi.fn(),
      confirm: vi.fn(async () => false),
      notify: vi.fn(),
    }
    const close = memoryClose()
    const { host } = createHost({ placeMembership, present, close })

    await host.place('team_house')

    expect(placeMembership).toHaveBeenCalledWith({ taskId: 'task_1', teamId: 'team_house' })
    expect(present.toast).toHaveBeenCalledWith('Task placed on list')
    expect(close.push).toHaveBeenCalled()
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('alerts Place failed and does not dismiss when the write fails', async () => {
    const present = {
      toast: vi.fn(),
      alert: vi.fn(),
      confirm: vi.fn(async () => false),
      notify: vi.fn(),
    }
    const close = memoryClose()
    const { host } = createHost({
      placeMembership: vi.fn(async () => {
        throw new Error('not in inbox')
      }),
      present,
      close,
    })

    await host.place('team_house')

    expect(present.alert).toHaveBeenCalledWith('Place failed', 'not in inbox')
    expect(present.toast).not.toHaveBeenCalled()
    expect(close.push).not.toHaveBeenCalled()
    expect(close.back).not.toHaveBeenCalled()
  })

  it('does not write when teamId is empty', async () => {
    const placeMembership = vi.fn(async () => undefined)
    const present = {
      toast: vi.fn(),
      alert: vi.fn(),
      confirm: vi.fn(async () => false),
      notify: vi.fn(),
    }
    const { host } = createHost({ placeMembership, present })

    await host.place('   ')

    expect(placeMembership).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
  })
})

const jpegFile = {
  name: 'shot.jpg',
  type: 'image/jpeg',
  size: 128,
  body: new Blob(['x'], { type: 'image/jpeg' }),
}

describe('createTaskEditWebHost selectImage', () => {
  it('uploads then registers an owner image onto the Task', async () => {
    const image = memoryImage()
    const { host } = createHost({ image, getIsRecipientDelegate: () => false })

    await host.selectImage(jpegFile)

    expect(image.generateUploadUrl).toHaveBeenCalled()
    expect(image.postFile).toHaveBeenCalledWith({
      url: 'https://upload.example',
      type: 'image/jpeg',
      body: jpegFile.body,
    })
    expect(image.registerTaskImage).toHaveBeenCalledWith('kg_1')
    expect(image.setTaskImage).toHaveBeenCalledWith('task_1', 'kg_1')
    expect(image.registerAttachment).not.toHaveBeenCalled()
    expect(image.addAttachments).not.toHaveBeenCalled()
    expect(host.view().localPreviewUri).toBe('blob:preview')
    expect(host.view().isUploadingImage).toBe(false)
  })

  it('drops the local preview when the same Task refreshes after the upload', async () => {
    const image = memoryImage()
    const { host } = createHost({ image, getIsRecipientDelegate: () => false })
    host.opened(seriesTask)
    await host.selectImage(jpegFile)

    host.opened(seriesTask)

    expect(host.view().localPreviewUri).toBeNull()
    expect(image.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
  })

  it('drops the local preview when the saved image arrives before the upload call returns', async () => {
    let refresh: () => void = () => {}
    const image = memoryImage({
      setTaskImage: vi.fn(async () => {
        refresh()
      }),
    })
    const { host } = createHost({ image, getIsRecipientDelegate: () => false })
    host.opened(seriesTask)
    refresh = () => host.opened(seriesTask)

    await host.selectImage(jpegFile)

    expect(host.view().localPreviewUri).toBeNull()
  })

  it('registers a recipient image as a Task attachment', async () => {
    const image = memoryImage()
    const { host } = createHost({ image, getIsRecipientDelegate: () => true })

    await host.selectImage(jpegFile)

    expect(image.registerAttachment).toHaveBeenCalledWith({
      storageId: 'kg_1',
      contentType: 'image/jpeg',
      fileName: 'shot.jpg',
      sizeBytes: 128,
    })
    expect(image.addAttachments).toHaveBeenCalledWith('task_1', ['kg_1'])
    expect(image.registerTaskImage).not.toHaveBeenCalled()
    expect(image.setTaskImage).not.toHaveBeenCalled()
  })

  it('rolls back the preview and notifies when upload fails', async () => {
    const image = memoryImage({
      postFile: vi.fn(async () => {
        throw new Error('Upload failed')
      }),
    })
    const present = {
      toast: vi.fn(),
      alert: vi.fn(),
      confirm: vi.fn(async () => false),
      notify: vi.fn(),
    }
    const { host } = createHost({ image, present })

    await host.selectImage(jpegFile)

    expect(image.registerTaskImage).not.toHaveBeenCalled()
    expect(image.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
    expect(host.view().localPreviewUri).toBeNull()
    expect(host.view().isUploadingImage).toBe(false)
    expect(present.notify).toHaveBeenCalledWith({
      title: 'Error',
      text: 'Failed to upload image',
      type: 'error',
    })
  })
})

const occurrenceDueTime = 1_704_067_200_000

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

describe('createTaskEditWebHost leave', () => {
  it('refuses attemptLeave until bindLeave', async () => {
    const close = memoryClose()
    const { host } = createHost({ close })
    host.opened(seriesTask)

    expect(await host.attemptLeave()).toBe(false)
    expect(close.push).not.toHaveBeenCalled()
    expect(close.back).not.toHaveBeenCalled()
  })

  it('leaves a clean Task after bindLeave', async () => {
    const close = memoryClose()
    const { host } = createHost({ close })
    host.opened(seriesTask)
    host.bindLeave()

    expect(await host.attemptLeave()).toBe(true)
    expect(close.push).toHaveBeenCalled()
  })

  it('dirty Virtual occurrence leave flushes like the Series head and navigates', async () => {
    const close = memoryClose()
    const form = memoryForm()
    const { host } = createHost({ close, form })
    host.opened(virtualTask)
    const snapshot = form.snapshot()
    form.reset(assign({}, snapshot, { title: 'Renamed standup' }))
    host.note()
    host.bindLeave()

    expect(host.view().isRecurrenceDirty).toBe(false)
    expect(await host.attemptLeave()).toBe(true)
    expect(close.push).toHaveBeenCalled()
    expect(host.view().needsScopeDecision).toBe(false)
  })

  it('handleRouteLeave allows leave when a Virtual occurrence is dirty after bindLeave', async () => {
    const form = memoryForm()
    const { host } = createHost({ form })
    host.opened(virtualTask)
    form.reset(assign({}, form.snapshot(), { title: 'Renamed standup' }))
    host.note()
    host.bindLeave()
    const next = vi.fn()

    host.handleRouteLeave(next)
    await vi.waitFor(() => {
      expect(next).toHaveBeenCalledWith(true)
    })
    expect(host.view().needsScopeDecision).toBe(false)
  })
})

const nonRecurringTask: TaskEditPersistOpenedTask = {
  _id: 'task_2',
  title: 'Buy milk',
  description: '',
  tagIds: [],
  priority: Priority.Neutral,
  teamId: 'team_1',
}

describe('createTaskEditWebHost opened form seed', () => {
  it('resets the form with persist Dates and rrule — host does not map CalendarDate/frequency', () => {
    const form = memoryForm()
    const { host } = createHost({ form })
    host.opened({
      _id: 'task_1',
      title: 'Standup',
      description: 'Notes',
      tagIds: ['tag-1'],
      priority: Priority.Neutral,
      teamId: 'team_1',
      dueTime: new Date(2026, 3, 1, 14, 30).getTime(),
      recurrence: { rrule: 'FREQ=DAILY', timezone: 'UTC', isActive: true },
    })

    const snapshot = form.snapshot()
    expect(snapshot.dueDate).toBeInstanceOf(Date)
    expect(snapshot.dueDate.getFullYear()).toBe(2026)
    expect(snapshot.dueDate.getMonth()).toBe(3)
    expect(snapshot.dueDate.getDate()).toBe(1)
    expect(snapshot.dueTime).toBeInstanceOf(Date)
    expect(snapshot.dueTime.getHours()).toBe(14)
    expect(snapshot.dueTime.getMinutes()).toBe(30)
    expect(snapshot.recurrenceRrule).toBe('FREQ=DAILY')
    expect(snapshot).not.toHaveProperty('recurrence')
  })

  it('patches a live description and keeps a dirty title', () => {
    const form = memoryForm()
    const { host } = createHost({ form })
    host.opened(seriesTask)
    form.patch({ title: 'Local title' })
    host.note()

    host.opened(assign({}, seriesTask, { title: 'Server title', description: 'Server notes' }))

    expect(form.snapshot().title).toBe('Local title')
    expect(form.snapshot().description).toBe('Server notes')
  })
})

describe('createTaskEditWebHost onFieldBlur', () => {
  it('persists a Series head edit on blur, and the Enter alias does not double-write', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({ persist: createWebTaskEditPersist(undefined, mutate), form })
    host.opened(seriesTask)
    form.reset(assign({}, form.snapshot(), { title: 'Renamed standup' }))
    host.note()

    await host.onFieldBlur()

    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'task_1', title: 'Renamed standup' }))

    // Enter-on-title runs the same seam; a clean form is a persist noop, not a second write.
    await host.onFieldBlur()

    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('persists a non-recurring edit on blur', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({ persist: createWebTaskEditPersist(undefined, mutate), form })
    host.opened(nonRecurringTask)
    form.reset(assign({}, form.snapshot(), { title: 'Buy oat milk' }))
    host.note()

    await host.onFieldBlur()

    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'task_2', title: 'Buy oat milk' }))
  })

  it('persists a first Due picked on an undated Task', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({ persist: createWebTaskEditPersist(undefined, mutate), form })
    host.opened(nonRecurringTask)
    const dueDate = new Date(2026, 9, 31)

    await host.applyDue({ hasDueDate: true, dueDate, dueTime: dueDate, recurrenceRrule: null })

    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'task_2', dueTime: dueDate.getTime() }))
  })

  it('persists a Virtual occurrence on blur like the Series head (ADR 0007)', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({ persist: createWebTaskEditPersist(undefined, mutate), form })
    host.opened(virtualTask)
    form.reset(assign({}, form.snapshot(), { title: 'Renamed standup' }))
    host.note()

    await host.onFieldBlur()

    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'task_1', title: 'Renamed standup' }))
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('occurrenceDueTime')
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('updateAllNext')
    expect(host.view().needsScopeDecision).toBe(false)
    expect(host.view().isRecurrenceDirty).toBe(false)
  })

  it('explicit save on a Virtual occurrence writes once without Recurrence edit scope', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({ persist: createWebTaskEditPersist(undefined, mutate), form })
    host.opened(virtualTask)
    form.reset(assign({}, form.snapshot(), { title: 'Renamed standup' }))
    host.note()

    await host.save()

    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'task_1', title: 'Renamed standup' }))
    expect(get(mutate.mock.calls, [0, 0])).not.toHaveProperty('occurrenceDueTime')
    expect(host.view().needsScopeDecision).toBe(false)
  })
})

const persistedImageState = () => ({
  storageId: 'kg_img',
  url: 'https://img.example/kg_img',
  attachments: [],
})

describe('createTaskEditWebHost saveImage', () => {
  it('records the export, downloads, and notifies success with a pending flag around the run', async () => {
    const hostBox: { view?: () => { isSavingImage: boolean } } = {}
    let pendingDuringExport: boolean | undefined
    const image = memoryImage({
      recordExport: vi.fn(async () => {
        pendingDuringExport = hostBox.view?.().isSavingImage
      }),
    })
    const present = {
      toast: vi.fn(),
      alert: vi.fn(),
      confirm: vi.fn(async () => false),
      notify: vi.fn(),
    }
    const { host } = createHost({ image, present, getImageState: persistedImageState })
    hostBox.view = () => host.view()

    const outcome = await host.saveImage()

    expect(outcome.status).toBe('saved')
    expect(image.recordExport).toHaveBeenCalledWith({ storageId: 'kg_img', taskId: 'task_1' })
    expect(image.download).toHaveBeenCalledWith({ url: 'https://img.example/kg_img', storageId: 'kg_img' })
    expect(present.notify).toHaveBeenCalledWith({ title: 'Success', text: 'Image saved', type: 'success' })
    expect(pendingDuringExport).toBe(true)
    expect(host.view().isSavingImage).toBe(false)
  })

  it('skips silently when there is no persisted image to export', async () => {
    const { host, options } = createHost()

    const outcome = await host.saveImage()

    expect(outcome.status).toBe('skipped')
    expect(options.image.recordExport).not.toHaveBeenCalled()
    expect(options.present.notify).not.toHaveBeenCalled()
  })

  it('notifies save failure and clears the pending flag', async () => {
    const image = memoryImage({
      recordExport: vi.fn(async () => {
        throw new Error('export failed')
      }),
    })
    const present = {
      toast: vi.fn(),
      alert: vi.fn(),
      confirm: vi.fn(async () => false),
      notify: vi.fn(),
    }
    const { host } = createHost({ image, present, getImageState: persistedImageState })

    const outcome = await host.saveImage()

    expect(outcome.status).toBe('failed')
    expect(present.notify).toHaveBeenCalledWith({ title: 'Error', text: 'Failed to save image', type: 'error' })
    expect(host.view().isSavingImage).toBe(false)
  })
})

describe('createTaskEditWebHost removeImage', () => {
  it('clears the Task image for an owner and releases the held preview', async () => {
    const image = memoryImage()
    const { host } = createHost({ image, getImageState: persistedImageState })
    await host.selectImage(jpegFile)

    await host.removeImage()

    expect(image.clearTaskImage).toHaveBeenCalledWith('task_1')
    expect(image.removeAttachment).not.toHaveBeenCalled()
    expect(host.view().localPreviewUri).toBeNull()
    expect(image.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
  })

  it('removes the recipient attachment that backs the image', async () => {
    const image = memoryImage()
    const { host } = createHost({
      image,
      getIsRecipientDelegate: () => true,
      getImageState: () => ({
        storageId: 'kg_img',
        url: 'https://img.example/kg_img',
        attachments: [{ _id: 'att_1', storageId: 'kg_img' }],
      }),
    })

    await host.removeImage()

    expect(image.removeAttachment).toHaveBeenCalledWith('task_1', 'att_1')
    expect(image.clearTaskImage).not.toHaveBeenCalled()
  })

  it('notifies and restores the preview when no attachment matches for a recipient', async () => {
    const image = memoryImage()
    const present = {
      toast: vi.fn(),
      alert: vi.fn(),
      confirm: vi.fn(async () => false),
      notify: vi.fn(),
    }
    const { host } = createHost({
      image,
      present,
      getIsRecipientDelegate: () => true,
      getImageState: persistedImageState,
    })
    await host.selectImage(jpegFile)

    await host.removeImage()

    expect(present.notify).toHaveBeenCalledWith({ title: 'Error', text: 'Failed to remove image', type: 'error' })
    expect(image.removeAttachment).not.toHaveBeenCalled()
    expect(image.clearTaskImage).not.toHaveBeenCalled()
    expect(host.view().localPreviewUri).toBe('blob:preview')
  })

  it('restores the preview and notifies when the remove write fails', async () => {
    const image = memoryImage({
      clearTaskImage: vi.fn(async () => {
        throw new Error('write failed')
      }),
    })
    const present = {
      toast: vi.fn(),
      alert: vi.fn(),
      confirm: vi.fn(async () => false),
      notify: vi.fn(),
    }
    const { host } = createHost({ image, present, getImageState: persistedImageState })
    await host.selectImage(jpegFile)

    await host.removeImage()

    expect(present.notify).toHaveBeenCalledWith({ title: 'Error', text: 'Failed to remove image', type: 'error' })
    expect(host.view().localPreviewUri).toBe('blob:preview')
  })
})

describe('createTaskEditWebHost applyDue', () => {
  const ownerRole = {
    isOwner: true,
    isDelegate: false,
    isShareChromeAvailable: true,
    isShareStatePending: false,
  }

  it('clears due through setHasDueDate', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({
      persist: createWebTaskEditPersist(ownerRole, mutate),
      form,
      getShareRole: () => ownerRole,
    })
    host.opened({
      _id: 'task_due',
      title: 'Buy milk',
      description: '',
      tagIds: [],
      priority: Priority.Neutral,
      teamId: 'team_1',
      dueTime: occurrenceDueTime,
    })
    await host.applyDue({
      hasDueDate: false,
      dueDate: new Date(2026, 0, 1),
      dueTime: new Date(2000, 0, 1, 0, 0, 0, 0),
      recurrenceRrule: null,
    })

    expect(host.view().hasDueDate).toBe(false)
    expect(mutate).toHaveBeenCalled()
  })

  it('writes due date, time, and rrule then saves when due is already on', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({
      persist: createWebTaskEditPersist(ownerRole, mutate),
      form,
      getShareRole: () => ownerRole,
    })
    host.opened(seriesTask)
    const dueDate = new Date(2026, 8, 5)
    const dueTime = new Date(2000, 0, 1, 16, 30)

    await host.applyDue({
      hasDueDate: true,
      dueDate,
      dueTime,
      recurrenceRrule: 'FREQ=WEEKLY',
    })

    expect(form.snapshot().dueDate).toBe(dueDate)
    expect(form.snapshot().dueTime).toBe(dueTime)
    expect(form.snapshot().recurrenceRrule).toBe('FREQ=WEEKLY')
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({ recurrence: expect.objectContaining({ rrule: 'FREQ=WEEKLY' }) }),
    )
  })
})

describe('createTaskEditWebHost applyTickCommand', () => {
  const clock = () => ({ nowMs: Date.UTC(2026, 8, 4, 12, 30), timezone: 'Europe/Paris' })

  it('writes a schedule command through applyDue and leaves the title', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({ persist: createWebTaskEditPersist(undefined, mutate), form, clock })
    host.opened(seriesTask)

    await host.applyTickCommand({ type: 'setQuick', quick: 'tomorrow' })

    expect(form.snapshot().title).toBe('Standup')
    expect(host.view().hasDueDate).toBe(true)
    expect(mutate).toHaveBeenCalled()
  })

  it('patches priority and tags without changing the title', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({ persist: createWebTaskEditPersist(undefined, mutate), form, clock })
    host.opened(nonRecurringTask)

    await host.applyTickCommand({ type: 'setPriority', priority: Priority.High })
    await host.applyTickCommand({ type: 'addTag', tagId: 'tag-work' })
    await host.applyTickCommand({ type: 'setTeam', teamId: 'team_home' })

    expect(form.snapshot().title).toBe('Buy milk')
    expect(form.snapshot().priority).toBe(Priority.High)
    expect(form.snapshot().tagIds).toEqual(['tag-work'])
    expect(form.snapshot().teamId).toBe('team_home')
    expect(mutate).toHaveBeenCalled()
  })

  it('does not save a second remove of the same tag', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({ persist: createWebTaskEditPersist(undefined, mutate), form, clock })
    host.opened(assign({}, nonRecurringTask, { tagIds: ['tag-work'] }))

    await host.applyTickCommand({ type: 'removeTag', tagId: 'tag-work' })
    expect(form.snapshot().tagIds).toEqual([])
    expect(mutate).toHaveBeenCalledTimes(1)

    await host.applyTickCommand({ type: 'removeTag', tagId: 'tag-work' })
    expect(form.snapshot().tagIds).toEqual([])
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it('does not write a google-locked field or a locked schedule', async () => {
    const mutate = vi.fn(async () => null)
    const form = memoryForm()
    const { host } = createHost({
      persist: createWebTaskEditPersist(undefined, mutate),
      form,
      clock,
      getFieldLock: () => ({ isGoogleTask: true, canEditDateTime: false }),
    })
    host.opened(nonRecurringTask)

    await host.applyTickCommand({ type: 'setPriority', priority: Priority.High })
    await host.applyTickCommand({ type: 'setQuick', quick: 'tomorrow' })

    expect(form.snapshot().title).toBe('Buy milk')
    expect(form.snapshot().priority).toBe(Priority.Neutral)
    expect(host.view().hasDueDate).toBe(false)
    expect(mutate).not.toHaveBeenCalled()
  })
})

describe('createTaskEditWebHost openTaskImage', () => {
  it('opens the task image from the registry and current storage', () => {
    const image = memoryImage()
    const { host } = createHost({
      image,
      getImageState: () => ({ storageId: 'img_1', url: 'https://img', attachments: [] }),
    })
    const registry = {
      img_1: { url: 'https://img', label: 'Task image', order: 0, canExport: true },
    }

    host.openTaskImage(registry)

    expect(image.openViewer).toHaveBeenCalledWith({
      registry,
      storageId: 'img_1',
      taskId: 'task_1',
    })
  })

  it('does not open when storage or task is missing', () => {
    const image = memoryImage()
    const { host } = createHost({
      image,
      getBaseTaskId: () => undefined,
      getImageState: () => ({ storageId: 'img_1', url: 'https://img', attachments: [] }),
    })

    host.openTaskImage({
      img_1: { url: 'https://img', label: 'Task image', order: 0, canExport: true },
    })

    expect(image.openViewer).not.toHaveBeenCalled()
  })
})
