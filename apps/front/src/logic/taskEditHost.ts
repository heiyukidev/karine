import { getUserTimezone } from '@karine/datetime'
import { assign, find, get, includes, map, pick } from 'lodash'
import { createPlaceChrome } from '@karine/task-logic/place-chrome'
import { isOrgTaskListRoute, resolveOrgTaskListRouteName } from './taskEditRoutes'
import {
  createTaskEditPersist,
  type RecurrenceDiscardConfirm,
  type RecurrenceScopeDecision,
  type TaskEditPersistApply,
  type TaskEditPersistForm,
  type TaskEditPersistOpenedTask,
  type TaskEditPersistPorts,
  type TaskFormValues,
} from '@karine/task-logic/persist'
import type { DueScheduleFormValues } from '@karine/task-logic/composer'
import { planTaskFieldWrite, tickCommandGuard, type TickFieldCommand } from '@karine/task-logic/tick-menu'
import type { TaskEditShareRole } from '@karine/task-logic/edit'
import {
  evaluateTaskImageSelect,
  planRemoveTaskImage,
  resolveTaskEditRouteLeave,
  runSaveTaskImage,
  runTaskImageUpload,
  taskImageFailureNotify,
  type SaveTaskImagePorts,
  type TaskImageNotify,
  type TaskImageUploadFile,
} from './taskEditWeb'

export const createWebTaskEditPersist = (
  shareRole: TaskEditShareRole | undefined,
  mutate: TaskEditPersistPorts['mutate'],
): TaskEditPersistForm =>
  createTaskEditPersist(shareRole, {
    mutate,
    createSchedule: () => ({
      trigger: () => undefined,
      cancel: () => undefined,
    }),
  })

export type TaskEditWebHostCloseContext = {
  currentRouteName?: string
  isDashboard?: boolean
  isOrgScoped?: boolean
  orgId: string
  teamId?: string
  tagId?: string
  query?: Record<string, unknown>
}

export type TaskEditWebHostCloseTarget =
  | { kind: 'back' }
  | { kind: 'push'; name: string; params: Record<string, string>; query?: Record<string, unknown> }

export type TaskEditWebHostClosePorts = {
  back: () => void
  push: (target: { name: string; params: Record<string, string>; query?: Record<string, unknown> }) => void
  historyBackRouteName: () => string | undefined
  getContext: () => TaskEditWebHostCloseContext
}

export type TaskEditWebHostPresent = {
  toast: (message: string) => void
  alert: (title: string, message: string) => void
  confirm: (confirm: RecurrenceDiscardConfirm) => Promise<boolean>
  notify: (payload: TaskImageNotify) => void
}

export type TaskEditWebHostForm = {
  snapshot: () => TaskFormValues
  reset: (values: TaskFormValues) => void
  patch: (values: Partial<TaskFormValues>) => void
}

export type TaskEditWebHostImagePorts = {
  generateUploadUrl: () => Promise<string>
  postFile: (args: { url: string; type: string; body: Blob }) => Promise<{ storageId: string }>
  registerAttachment: (args: {
    storageId: string
    contentType: string
    fileName: string
    sizeBytes: number
  }) => Promise<void>
  addAttachments: (taskId: string, storageIds: string[]) => Promise<void>
  registerTaskImage: (storageId: string) => Promise<void>
  setTaskImage: (taskId: string, storageId: string) => Promise<void>
  createObjectURL: (file: Blob) => string
  revokeObjectURL: (uri: string) => void
  recordExport: SaveTaskImagePorts['recordExport']
  download: SaveTaskImagePorts['download']
  removeAttachment: (taskId: string, attachmentId: string) => Promise<void>
  clearTaskImage: (taskId: string) => Promise<void>
  openViewer: (args: { registry: TaskEditWebHostImageRegistry; storageId: string; taskId: string }) => void
}

export type TaskEditWebHostImageRegistry = Record<
  string,
  { url: string; label: string; order: number; canExport: boolean }
>

export type TaskEditWebHostImageState = {
  storageId?: string | null
  url?: string | null
  attachments?: readonly { _id: string; storageId: string }[]
}

export type TaskEditWebHostOptions = {
  persist: TaskEditPersistForm
  form: TaskEditWebHostForm
  close: TaskEditWebHostClosePorts
  present: TaskEditWebHostPresent
  placeMembership: (args: { taskId: string; teamId: string }) => Promise<unknown>
  image: TaskEditWebHostImagePorts
  getTaskId: () => string
  getBaseTaskId: () => string | undefined
  getIsRecipientDelegate: () => boolean
  getImageState: () => TaskEditWebHostImageState
  getShareRole?: () => TaskEditShareRole | undefined
  getFieldLock?: () => { isGoogleTask: boolean; canEditDateTime: boolean }
  clock?: () => { nowMs: number; timezone: string }
  onChange?: () => void
}

const TASK_EDIT_BACK_LIST_ROUTE_NAMES = ['tasks', 'dashboard']

const isTaskEditBackListRoute = (routeName?: string): boolean =>
  isOrgTaskListRoute(routeName) || includes(TASK_EDIT_BACK_LIST_ROUTE_NAMES, routeName)

export const resolveTaskEditCloseTarget = (
  context: TaskEditWebHostCloseContext,
  historyBackRouteName?: string,
): TaskEditWebHostCloseTarget => {
  if (isTaskEditBackListRoute(historyBackRouteName)) {
    return { kind: 'back' }
  }
  if (get(context, 'isDashboard') === true) {
    return { kind: 'push', name: 'dashboard', params: { orgId: get(context, 'orgId') } }
  }
  if (get(context, 'isOrgScoped') === true) {
    const listRouteName = resolveOrgTaskListRouteName(get(context, 'currentRouteName'))
    const tagId = get(context, 'tagId')
    const params: Record<string, string> = { orgId: get(context, 'orgId') }
    if (typeof tagId === 'string') {
      params.tagId = tagId
    }
    return { kind: 'push', name: listRouteName, params }
  }
  return {
    kind: 'push',
    name: 'tasks',
    params: { orgId: get(context, 'orgId'), teamId: get(context, 'teamId') ?? '' },
    query: get(context, 'query'),
  }
}

const applyCloseTarget = (ports: TaskEditWebHostClosePorts, target: TaskEditWebHostCloseTarget) => {
  if (target.kind === 'back') {
    ports.back()
    return
  }
  ports.push(
    get(target, 'query') === undefined
      ? { name: target.name, params: target.params }
      : { name: target.name, params: target.params, query: target.query },
  )
}

const applyPersistFormSync = (form: TaskEditWebHostForm, applied: TaskEditPersistApply) => {
  const formSync = applied.formSync
  if (!formSync) return
  if (formSync.kind === 'reset') {
    form.reset(formSync.values)
    return
  }
  form.patch(formSync.values)
}

export const createTaskEditWebHost = (options: TaskEditWebHostOptions) => {
  const persist = options.persist
  const notifyView = () => options.onChange?.()
  const closeWith = (context: TaskEditWebHostCloseContext) => {
    applyCloseTarget(options.close, resolveTaskEditCloseTarget(context, options.close.historyBackRouteName()))
  }

  let localPreviewUri: string | null = null
  let isUploadingImage = false
  let isSavingImage = false
  let suppressNote = false
  let skipLeaveGuard = false
  let pendingLeaveNext: ((value?: boolean) => void) | null = null
  let stopLeave: (() => void) | null = null

  const revokePreview = () => {
    if (localPreviewUri) {
      options.image.revokeObjectURL(localPreviewUri)
    }
    localPreviewUri = null
  }

  const applyPersist = (applied: TaskEditPersistApply) => {
    applyPersistFormSync(options.form, applied)
    notifyView()
    return applied
  }

  const currentSnapshot = () =>
    assign({}, { formValues: options.form.snapshot() }, { hasDueDate: persist.view().hasDueDate })

  const shareRole = () =>
    options.getShareRole?.() ?? {
      isOwner: false,
      isDelegate: false,
      isShareChromeAvailable: false,
      isShareStatePending: false,
    }

  const applyDue = async (next: DueScheduleFormValues) => {
    if (!next.hasDueDate) {
      return applyPersist(await persist.setHasDueDate(false, currentSnapshot().formValues, shareRole()))
    }
    options.form.patch({
      dueDate: get(next, 'dueDate'),
      dueTime: get(next, 'dueTime'),
      recurrenceRrule: get(next, 'recurrenceRrule'),
    })
    // A first Due only notes in persist; web has no debounce to write it, so save like any Due change.
    if (!persist.view().hasDueDate) {
      applyPersist(await persist.setHasDueDate(true, currentSnapshot().formValues, shareRole()))
    }
    return applyPersist(await persist.save(currentSnapshot().formValues))
  }

  const applyTickCommand = async (command: TickFieldCommand) => {
    const lock = options.getFieldLock?.() ?? { isGoogleTask: false, canEditDateTime: true }
    const guard = tickCommandGuard(command)
    if (guard === 'schedule' && lock.canEditDateTime !== true) return
    if (guard === 'googleFields' && lock.isGoogleTask === true) return
    const clock = options.clock?.() ?? { nowMs: Date.now(), timezone: getUserTimezone() }
    const write = planTaskFieldWrite({
      snapshot: { values: options.form.snapshot(), hasDueDate: persist.view().hasDueDate },
      command,
      clock,
    })
    if (write.kind === 'noop') return
    if (write.kind === 'due') return applyDue(write.due)
    options.form.patch(write.patch)
    const current = currentSnapshot()
    if (persist.view(current).isRecurrenceDirty) return { view: persist.view(current) }
    return applyPersist(await persist.save(current.formValues))
  }

  return {
    view: () =>
      assign({}, persist.view(), {
        localPreviewUri,
        isUploadingImage,
        isSavingImage,
      }),
    opened: (task?: TaskEditPersistOpenedTask | null) => {
      suppressNote = true
      const applied = persist.opened(task)
      // The refreshed Task carries the saved image, which can land before the upload call returns.
      revokePreview()
      if (applied.formValues) {
        options.form.reset(applied.formValues)
        persist.note({ formValues: applied.formValues, hasDueDate: applied.view.hasDueDate })
      }
      suppressNote = false
      return applyPersist(applied)
    },
    note: (values?: TaskFormValues) => {
      if (suppressNote) return persist.view()
      const applied = persist.note(
        assign({}, { formValues: values ?? options.form.snapshot() }, { hasDueDate: persist.view().hasDueDate }),
      )
      notifyView()
      return applied
    },
    share: (args: Parameters<TaskEditPersistForm['share']>[0]) => persist.share(args).then(applyPersist),
    save: async () => applyPersist(await persist.save(currentSnapshot().formValues)),
    // Blur/Enter seam (front ADR 0007): Virtual occurrence field persist matches the Series
    // head. Recurrence-dirty leftover chrome still skips blur (neither writes nor presents
    // scope). Everything else — including a dirty Virtual occurrence — delegates to persist.save.
    onFieldBlur: async () => {
      const current = currentSnapshot()
      if (persist.view(current).isRecurrenceDirty) {
        return { view: persist.view(current) }
      }
      return applyPersist(await persist.save(current.formValues))
    },
    scope: async (decision: RecurrenceScopeDecision | null) =>
      applyPersist(await persist.scope(decision, currentSnapshot().formValues)),
    discardRecurrence: async () => {
      const result = await persist.discardRecurrence()
      notifyView()
      return result
    },
    setHasDueDate: async (hasDueDate: boolean) =>
      applyPersist(await persist.setHasDueDate(hasDueDate, currentSnapshot().formValues, shareRole())),
    applyDue,
    applyTickCommand,
    openTaskImage: (registry: TaskEditWebHostImageRegistry) => {
      const image = options.getImageState()
      const storageId = get(image, 'storageId')
      const taskId = options.getBaseTaskId()
      const url = localPreviewUri ?? get(image, 'url')
      if (!storageId || !taskId || !url) return
      options.image.openViewer({ registry, storageId, taskId })
    },
    bindLeave: () => {
      stopLeave?.()
      stopLeave = persist.bindLeave({
        navigateAway: () => {
          skipLeaveGuard = true
          if (pendingLeaveNext) {
            const next = pendingLeaveNext
            pendingLeaveNext = null
            next(true)
            return
          }
          closeWith(options.close.getContext())
        },
        presentAlert: (title, message, buttons) => {
          void options.present
            .confirm({
              title,
              body: message ?? '',
              buttons: map(buttons ?? [], (button) =>
                assign(
                  {
                    text: get(button, 'text') ?? '',
                    role: get(button, 'style') === 'destructive' ? ('confirm' as const) : ('cancel' as const),
                  },
                  get(button, 'style') ? { style: get(button, 'style') } : {},
                ),
              ),
            })
            .then((leave) => {
              if (!leave) return
              const leaveButton = find(buttons, (button) => get(button, 'style') === 'destructive')
              get(leaveButton, 'onPress')?.()
            })
        },
        presentConfirm: options.present.confirm,
        apply: applyPersist,
      })
      return stopLeave
    },
    attemptLeave: () => persist.attemptLeave(),
    handleRouteLeave: (next: (value?: boolean) => void) => {
      const action = resolveTaskEditRouteLeave({ skipLeaveGuard })
      skipLeaveGuard = false
      if (action === 'proceed') {
        next()
        return
      }
      pendingLeaveNext = next
      void persist.attemptLeave().then((allowed) => {
        if (resolveTaskEditRouteLeave({ persistAllowed: allowed }) === 'waitForPersistNavigate') return
        if (pendingLeaveNext === next) {
          pendingLeaveNext = null
          next(false)
        }
      })
    },
    close: (context?: TaskEditWebHostCloseContext) => {
      closeWith(context ?? options.close.getContext())
    },
    place: async (teamId: string) =>
      createPlaceChrome({
        taskId: options.getTaskId(),
        ports: { placeMembership: options.placeMembership },
        present: {
          toast: options.present.toast,
          alert: options.present.alert,
          dismiss: () => closeWith(options.close.getContext()),
        },
      }).place(teamId),
    selectImage: async (file?: TaskImageUploadFile | null) => {
      const evaluated = evaluateTaskImageSelect(file)
      if (evaluated.status === 'empty') return
      if (evaluated.status === 'reject') {
        options.present.notify(evaluated.notify)
        return
      }
      if (!file) return

      revokePreview()
      localPreviewUri = options.image.createObjectURL(get(file, 'body'))
      isUploadingImage = true
      notifyView()
      const uploaded = await runTaskImageUpload(
        {
          file,
          taskId: options.getTaskId(),
          isRecipientDelegate: options.getIsRecipientDelegate() === true,
        },
        pick(options.image, [
          'generateUploadUrl',
          'postFile',
          'registerAttachment',
          'addAttachments',
          'registerTaskImage',
          'setTaskImage',
        ]),
      )
      if (uploaded.status === 'failed') {
        revokePreview()
        options.present.notify(uploaded.notify)
      }
      isUploadingImage = false
      notifyView()
    },
    saveImage: async () => {
      if (isSavingImage) return { status: 'skipped' as const }
      const image = options.getImageState()
      isSavingImage = true
      notifyView()
      try {
        const outcome = await runSaveTaskImage(
          {
            storageId: get(image, 'storageId'),
            url: get(image, 'url'),
            localPreviewUri,
            isUploading: isUploadingImage,
            taskId: options.getBaseTaskId(),
          },
          assign({}, pick(options.image, ['recordExport', 'download']), {
            notify: options.present.notify,
          }),
        )
        return outcome
      } finally {
        isSavingImage = false
        notifyView()
      }
    },
    removeImage: async () => {
      const image = options.getImageState()
      // Hold the local preview while the remove is in flight; restore it on any failure.
      const previousUri = localPreviewUri
      localPreviewUri = null
      notifyView()
      const plan = planRemoveTaskImage({
        isRecipientDelegate: options.getIsRecipientDelegate() === true,
        storageId: get(image, 'storageId'),
        attachments: get(image, 'attachments') ?? [],
      })
      if (plan.status === 'fail') {
        localPreviewUri = previousUri
        notifyView()
        options.present.notify(plan.notify)
        return plan
      }
      try {
        if (plan.status === 'removeAttachment') {
          await options.image.removeAttachment(options.getTaskId(), plan.attachmentId)
        } else {
          await options.image.clearTaskImage(options.getTaskId())
        }
        if (previousUri) options.image.revokeObjectURL(previousUri)
        notifyView()
        return plan
      } catch {
        localPreviewUri = previousUri
        notifyView()
        const notify = taskImageFailureNotify('remove')
        options.present.notify(notify)
        return { status: 'fail' as const, notify }
      }
    },
    stop: () => {
      stopLeave?.()
      stopLeave = null
      revokePreview()
    },
  }
}

export type TaskEditWebHost = ReturnType<typeof createTaskEditWebHost>
