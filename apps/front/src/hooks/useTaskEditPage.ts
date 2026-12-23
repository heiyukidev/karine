import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useForm } from '@tanstack/vue-form'
import { get, omit } from 'lodash'
import { Priority } from '@karine/types'
import { occurrenceWriteArgs } from '@karine/types/series'
import { getUserTimezone, startOfLocalDay } from '@karine/datetime'
import { createTaskEditPage, resolveShareStateQueryView } from '@karine/task-logic/edit'
import type { TaskFormValues } from '@karine/task-logic/persist'
import { createTaskWriteTransport } from '@karine/task-logic/writes'
import { useUnarchiveScope, useTaskById, useUpdateTask, useCreateTask } from '@/hooks/task.hooks'
import { useTaskShareState } from '@/hooks/taskSharing.hooks'
import { useMe } from '@/hooks/me.hooks'
import { useTaskEditHost } from '@/hooks/useTaskEditHost'
import { useTaskEditCta, useTaskEditCtaPorts } from '@/composables/useTaskEditCta'
import { followsWrite, useTaskEditScope } from '@/composables/useTaskEditScope'

const emptyDue = () => new Date(startOfLocalDay(Date.now(), getUserTimezone()))

const emptyFormValues = (): TaskFormValues => ({
  title: '',
  description: '',
  tagIds: [],
  priority: Priority.Neutral,
  teamId: '',
  dueDate: emptyDue(),
  dueTime: emptyDue(),
  recurrenceRrule: null,
})

export function useTaskEditPage() {
  const route = useRoute()
  const editHost = useTaskEditScope()
  const orgIdRef = computed(() => route.params.orgId as string | undefined)
  const taskId = editHost.taskId
  const baseTaskId = computed(() => get(occurrenceWriteArgs(taskId.value ?? ''), 'baseTaskId'))
  const updateTask = useUpdateTask(orgIdRef)
  const createTask = useCreateTask(orgIdRef)

  const { task: taskById, seriesHead, isLoadingTaskById } = useTaskById(orgIdRef, taskId)
  const me = useMe()
  const { shareState, isPending: isShareStatePending } = useTaskShareState(baseTaskId)
  const shareQuery = computed(() =>
    resolveShareStateQueryView({
      taskId: baseTaskId.value,
      skipped: !baseTaskId.value,
      data: isShareStatePending.value ? undefined : shareState.value,
      error: null,
    }),
  )
  const shareStateStatus = computed(() => get(shareQuery.value, 'status'))

  const unarchiveScope = useUnarchiveScope(orgIdRef, taskId)

  const closeRef = ref(() => {})
  const ctaPorts = useTaskEditCtaPorts({
    orgId: orgIdRef,
    onDismiss: () => {
      closeRef.value()
    },
  })
  const writes = createTaskWriteTransport({
    kind: 'onlineConvex',
    create: (input) => createTask(input),
    update: async (args) => {
      const updatedTask = await updateTask(
        get(args, 'taskId'),
        omit(args, ['taskId']) as Parameters<typeof updateTask>[1],
        { skipOccurrenceContext: isRecipientDelegate.value },
      )
      if (followsWrite(taskId.value ?? '', updatedTask?._id)) await editHost.followTask(updatedTask!._id)
      return updatedTask ? { title: updatedTask.title, tagIds: updatedTask.tagIds } : null
    },
  })
  const page = createTaskEditPage({
    persist: {
      mutate: (args) => writes.persistEdit(args),
      createSchedule: () => ({
        trigger: () => undefined,
        cancel: () => undefined,
      }),
    },
    cta: ctaPorts,
  })

  const pageArgs = computed(() => ({
    formRow: taskById.value ?? null,
    seriesHead: seriesHead.value ?? null,
    shareQuery: shareQuery.value,
    currentUserId: get(me.value, '_id'),
    unarchiveScope: unarchiveScope.value,
    taskId: taskId.value ?? '',
  }))
  const sessionView = computed(() => page.assemble(pageArgs.value))
  const shareRole = computed(() => get(sessionView.value, 'shareRole'))
  const showShare = computed(() => get(sessionView.value, 'showShare') === true)
  const isRecipientDelegate = computed(() => get(shareRole.value, 'isDelegate') === true)

  let onFieldBlur: () => Promise<unknown> = async () => {}
  let readFieldLock = (): { isGoogleTask: boolean; canEditDateTime: boolean } => ({
    isGoogleTask: false,
    canEditDateTime: true,
  })
  const form = useForm({
    defaultValues: emptyFormValues(),
    validators: {
      onBlur() {
        void onFieldBlur()
      },
    },
  })

  const {
    isPlacing,
    isRecurrenceDirty,
    needsScopeDecision,
    isUploadingImage,
    isSavingImage,
    displayImageUrl,
    canExportImage,
    imageStorageId: imageStorageIdFromHost,
    baseTaskId: baseTaskIdFromHost,
    attachments,
    opened: openedPersist,
    note,
    share,
    save,
    onFieldBlur: hostOnFieldBlur,
    scope,
    discardRecurrence,
    setHasDueDate,
    applyDue,
    applyTickCommand,
    openTaskImage: openTaskImageFromHost,
    close,
    place,
    selectImageFromInput,
    removeImage,
    view: hostView,
  } = useTaskEditHost({
    persist: page.persist,
    form: {
      snapshot: () => form.state.values as TaskFormValues,
      reset: (values) => {
        form.reset(values)
      },
      patch: (values) => {
        const title = get(values, 'title')
        if (title !== undefined) form.setFieldValue('title', title)
        const description = get(values, 'description')
        if (description !== undefined) form.setFieldValue('description', description)
        const tagIds = get(values, 'tagIds')
        if (tagIds !== undefined) form.setFieldValue('tagIds', tagIds)
        const priority = get(values, 'priority')
        if (priority !== undefined) form.setFieldValue('priority', priority)
        const dueDate = get(values, 'dueDate')
        if (dueDate !== undefined) form.setFieldValue('dueDate', dueDate)
        const dueTime = get(values, 'dueTime')
        if (dueTime !== undefined) form.setFieldValue('dueTime', dueTime)
        const recurrenceRrule = get(values, 'recurrenceRrule')
        if (recurrenceRrule !== undefined) form.setFieldValue('recurrenceRrule', recurrenceRrule)
        const teamId = get(values, 'teamId')
        if (teamId !== undefined) form.setFieldValue('teamId', teamId)
      },
    },
    taskId,
    orgId: orgIdRef,
    isRecipientDelegate,
    shareRole,
    imageStorageId: computed(() => get(taskById.value, 'imageStorageId')),
    getFieldLock: () => readFieldLock(),
  })
  onFieldBlur = hostOnFieldBlur

  const closeComposer = () => {
    close()
  }
  closeRef.value = closeComposer

  const hasDueDate = computed(() => get(hostView.value, 'hasDueDate') === true)
  const formValues = form.useStore((state) => state.values)

  watch(
    formValues,
    (values) => {
      note(values as TaskFormValues)
    },
    { deep: true },
  )

  const {
    renderPlan: chromePlan,
    myDone,
    archive,
    complete,
    delete: remove,
    unarchive,
    pause,
    resume,
    toggleMyDone,
    isPausePending,
    isResumePending,
    isMyDonePending,
  } = useTaskEditCta({
    page,
    pageArgs,
    persistViewTick: isRecurrenceDirty,
  })
  readFieldLock = () => ({
    isGoogleTask: get(chromePlan.value, ['fieldLock', 'isGoogleTask']) === true,
    canEditDateTime: get(chromePlan.value, ['fieldLock', 'canEditDateTime']) === true,
  })

  watch(
    [taskId, taskById],
    ([id, task]) => {
      if (!id || !task) {
        return
      }
      openedPersist(task)
    },
    { immediate: true },
  )

  watch(
    [shareRole, shareStateStatus, shareState],
    () => {
      void share({
        shareRole: shareRole.value,
        status: shareStateStatus.value,
        canDelegateEdit: get(shareState.value, 'canDelegateEdit') === true,
      })
    },
    { immediate: true },
  )

  return {
    form,
    taskById,
    isLoadingTaskById,
    taskId,
    chromePlan,
    showShare,
    isPlacing,
    isRecurrenceDirty,
    needsScopeDecision,
    isUploadingImage,
    isSavingImage,
    displayImageUrl,
    canExportImage,
    imageStorageId: imageStorageIdFromHost,
    baseTaskId: baseTaskIdFromHost,
    attachments,
    save,
    onFieldBlur: hostOnFieldBlur,
    scope,
    discardRecurrence,
    setHasDueDate,
    applyDue,
    applyTickCommand,
    openTaskImage: openTaskImageFromHost,
    close: closeComposer,
    place,
    selectImageFromInput,
    removeImage,
    hasDueDate,
    myDone,
    archive,
    complete,
    remove,
    unarchive,
    pause,
    resume,
    toggleMyDone,
    isPausePending,
    isResumePending,
    isMyDonePending,
  }
}

export type UseTaskEditPage = ReturnType<typeof useTaskEditPage>
