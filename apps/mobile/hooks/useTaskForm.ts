import { useForm, useStore, type ReactFormExtendedApi } from '@tanstack/react-form'
import { debounce, forEach, get, has, isEqual, pick, pickBy } from 'lodash'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type ConvexTask } from '@/hooks/tasks'
import { useOrgDeviceCopy } from '@/hooks/deviceCopy'
import { useTags } from '@/hooks/tags'
import {
  type EditSubmitOutcome,
  type RecurrenceScopeDecision,
  type TaskEditLeaveBeforeRemoveEvent,
  type TaskEditLeavePresentAlert,
  type TaskEditPersistApply,
  type TaskEditPersistForm,
  type TaskEditPersistPorts,
  type TaskEditPersistView,
  type TaskEditRecurrenceDiscardResult,
  type TaskFormValues,
} from '@karine/task-logic/persist'
import type { ShareStateQueryStatus, TaskEditShareRole } from '@karine/task-logic/edit'
import { tagCatalogForNlp } from '@karine/task-logic/title-tags'
import { presentConfirm } from '@/logic/rnPresent'

export type { RecurrenceScopeDecision } from '@karine/task-logic/persist'
export type { TaskFormValues }

const selectFormValues = (s: unknown) => (s as { values: TaskFormValues }).values

const NO_TAGS: ReturnType<typeof useTags>['tags'] = []

export type TaskFormMode = {
  taskId: string
  task: ConvexTask | null
  isLoadingTaskById: boolean
  persist: TaskEditPersistForm
  navigateAway: () => void
  presentAlert: TaskEditLeavePresentAlert
  subscribeBeforeRemove: (handler: (event: TaskEditLeaveBeforeRemoveEvent) => void) => () => void
  shareRole: TaskEditShareRole
  shareStateStatus: ShareStateQueryStatus
  shareState: { canDelegateEdit?: boolean } | null
}

export type TaskFormReturn = {
  form: ReactFormExtendedApi<TaskFormValues, any, any, any, any, any, any, any, any, any, any, any>
  isLoading: boolean
  task: ConvexTask | null
  submit: (scopeDecision?: RecurrenceScopeDecision) => Promise<EditSubmitOutcome | undefined>
  needsScopeDecision: boolean
  hasDueDate: boolean
  setHasDueDate: (v: boolean) => void
  dismissScopeModal: () => void
  isDirty: boolean
  isRecurrenceDirty: boolean
  discardRecurrence: () => Promise<TaskEditRecurrenceDiscardResult>
  attemptLeave: () => Promise<boolean>
}

export function useTaskEditPersistPorts(): TaskEditPersistPorts {
  const copy = useOrgDeviceCopy()
  const copyRef = useRef(copy)
  copyRef.current = copy
  return useMemo(
    () => ({
      mutate: async (args) => {
        const patch = pickBy(
          pick(args, ['title', 'description', 'tagIds', 'dueTime', 'priority', 'teamId', 'recurrence']),
          (value) => value !== undefined,
        )
        const result = copyRef.current.write({
          type: 'editTask',
          taskId: args.taskId,
          patch,
          ...(has(patch, 'recurrence') ? { scope: 'thisOccurrence' as const } : {}),
        })
        if (!result.ok) {
          throw new Error(
            result.reason === 'scope_needed' ? 'Choose how this recurrence should change' : 'This edit cannot be saved',
          )
        }
        return { title: args.title, tagIds: args.tagIds }
      },
      createSchedule: (run) => {
        const fn = debounce(run, 500)
        return { trigger: () => fn(), cancel: () => fn.cancel() }
      },
    }),
    [],
  )
}

export function useTaskForm(mode: TaskFormMode): TaskFormReturn {
  const task = get(mode, 'task') ?? null
  const isLoadingTaskById = get(mode, 'isLoadingTaskById') === true
  const shareRole = mode.shareRole
  const shareStateStatus = mode.shareStateStatus
  const shareState = mode.shareState
  const persist = mode.persist

  const { tags, isLoading: tagsLoading } = useTags()
  const stableTags = tagsLoading ? NO_TAGS : tags
  const tagCatalog = useMemo(() => tagCatalogForNlp(stableTags), [stableTags])

  // TanStack's reset(values) replaces options.defaultValues, and useForm re-applies
  // whatever defaultValues it renders with to an untouched form. Track each reset here
  // so a row that loads after mount is not overwritten by the empty mount defaults.
  const [formDefaults, setFormDefaults] = useState(() => persist.opened(task).formValues as TaskFormValues)
  const [view, setView] = useState<TaskEditPersistView>(() => persist.view())

  const form = useForm({
    defaultValues: formDefaults,
  })
  const formRef = useRef(form)
  formRef.current = form

  const canDelegateEdit = get(shareState, 'canDelegateEdit') === true

  const commitApply = useCallback((applied: TaskEditPersistApply): TaskEditPersistApply => {
    setView((prev) => (isEqual(prev, applied.view) ? prev : applied.view))
    const form = formRef.current
    const formSync = applied.formSync
    if (formSync) {
      const current = form.state.values as TaskFormValues
      if (formSync.kind === 'reset') {
        if (!isEqual(current, formSync.values)) {
          form.reset(formSync.values)
          setFormDefaults(formSync.values)
        }
      } else {
        forEach(formSync.values, (value, field) => {
          if (value !== undefined && !isEqual(get(current, field), value)) {
            form.setFieldValue(field as keyof TaskFormValues, value)
          }
        })
      }
    }
    if (applied.error) {
      console.error(applied.error)
    }
    return applied
  }, [])

  useEffect(
    () =>
      persist.bindLeave({
        navigateAway: mode.navigateAway,
        presentAlert: mode.presentAlert,
        presentConfirm,
        subscribeBeforeRemove: (handler) => mode.subscribeBeforeRemove(handler),
        apply: commitApply,
      }),
    [commitApply, mode.navigateAway, mode.presentAlert, mode.subscribeBeforeRemove, persist],
  )

  useEffect(() => {
    void persist
      .share({
        shareRole,
        status: shareStateStatus,
        canDelegateEdit,
      })
      .then(commitApply)
  }, [canDelegateEdit, commitApply, persist, shareRole, shareStateStatus])

  useEffect(() => {
    if (!task) return
    commitApply(persist.opened(task))
  }, [task, persist, commitApply])

  const formValues = useStore(form.store, selectFormValues)

  useEffect(() => {
    commitApply(persist.note({ formValues, hasDueDate: view.hasDueDate }, tagCatalog))
  }, [commitApply, formValues, persist, tagCatalog, view.hasDueDate])

  const submit = useCallback(
    async (scopeDecision?: RecurrenceScopeDecision): Promise<EditSubmitOutcome | undefined> => {
      const values = formRef.current.state.values as TaskFormValues
      if (scopeDecision) {
        return commitApply(await persist.scope(scopeDecision, values)).outcome
      }
      return commitApply(await persist.save(values)).outcome
    },
    [commitApply, persist],
  )

  const setHasDueDate = useCallback(
    (next: boolean) => {
      const values = formRef.current.state.values as TaskFormValues
      void persist.setHasDueDate(next, values, shareRole).then(commitApply)
    },
    [commitApply, persist, shareRole],
  )

  const dismissScopeModal = useCallback(() => {
    void persist.scope(null).then(commitApply)
  }, [commitApply, persist])

  const discardRecurrence = useCallback(() => persist.discardRecurrence(), [persist])

  const attemptLeave = useCallback(() => {
    return persist.attemptLeave()
  }, [persist])

  return {
    form,
    isLoading: isLoadingTaskById,
    task: task ?? null,
    submit,
    needsScopeDecision: view.needsScopeDecision,
    hasDueDate: view.hasDueDate,
    setHasDueDate,
    dismissScopeModal,
    isDirty: view.isDirty,
    isRecurrenceDirty: view.isRecurrenceDirty,
    discardRecurrence,
    attemptLeave,
  }
}
