import { computed, onUnmounted, ref, toValue, type ComputedRef, type MaybeRefOrGetter, type Ref } from 'vue'
import { get } from 'lodash'
import { notify } from '@/lib/toast'
import { presentConfirmWithButtons } from '@/composables/useConfirmDialog'
import {
  type DestructiveScopeMutationArgs,
  type TaskEditCtaFlags,
  type TaskEditChromeRenderPlan,
  type TaskEditConfirm,
  type TaskEditCtaPorts,
  type TaskEditPage,
  type TaskEditPageAssembleArgs,
} from '@karine/task-logic/edit'
import { occurrenceId } from '@karine/types/series'
import {
  useArchiveTask,
  useDeleteTask,
  useMarkTaskAsCompleted,
  usePauseSeries,
  useReenableSeries,
  useUnarchiveTask,
} from '@/hooks/task.hooks'
import { useToggleMyDone } from '@/hooks/taskSharing.hooks'

export type UseTaskEditCtaPortsInput = {
  orgId: MaybeRefOrGetter<string | undefined>
  onDismiss: () => void
}

export type UseTaskEditCtaInput = {
  page: TaskEditPage
  pageArgs: MaybeRefOrGetter<TaskEditPageAssembleArgs>
  persistViewTick: MaybeRefOrGetter<unknown>
}

export type UseTaskEditCta = {
  flags: ComputedRef<TaskEditCtaFlags>
  renderPlan: ComputedRef<TaskEditChromeRenderPlan>
  myDone: ComputedRef<boolean>
  archive: () => void
  complete: () => void
  delete: () => void
  unarchive: () => void
  pause: () => void
  resume: () => void
  toggleMyDone: (next: boolean) => Promise<void>
  isPausePending: Ref<boolean>
  isResumePending: Ref<boolean>
  isMyDonePending: Ref<boolean>
}

const presentToast = (message: string) => {
  notify({ title: 'Success', text: message, type: 'success' })
}

const presentAlert = (title: string, message: string) => {
  notify({ title, text: message, type: 'error' })
}

const presentConfirm = (confirm: TaskEditConfirm) => presentConfirmWithButtons(confirm)

const toMutationTaskId = (args: DestructiveScopeMutationArgs) => {
  const occurrenceDueTime = get(args, 'occurrenceDueTime')
  return typeof occurrenceDueTime === 'number'
    ? occurrenceId({
        kind: 'virtual',
        seriesRootId: get(args, 'taskId'),
        slot: occurrenceDueTime,
      })
    : get(args, 'taskId')
}

export function useTaskEditCtaPorts(input: UseTaskEditCtaPortsInput): TaskEditCtaPorts {
  const orgId = computed(() => toValue(input.orgId))
  const archiveTaskMutation = useArchiveTask(orgId)
  const unarchiveTaskMutation = useUnarchiveTask(orgId)
  const deleteTaskMutation = useDeleteTask(orgId)
  const { mutateAsync: markTaskAsCompletedMutation } = useMarkTaskAsCompleted(orgId)
  const { mutate: pauseSeriesMutation } = usePauseSeries()
  const { mutate: reenableSeriesMutation } = useReenableSeries()
  const toggleMyDoneMutation = useToggleMyDone()

  return {
    mutateArchive: (args) => archiveTaskMutation(toMutationTaskId(args)),
    mutateComplete: (args) => markTaskAsCompletedMutation(toMutationTaskId(args)),
    mutateDelete: (args) => deleteTaskMutation(toMutationTaskId(args)),
    mutateUnarchive: (args) => unarchiveTaskMutation(get(args, 'taskId')),
    mutatePause: async (args) => {
      await pauseSeriesMutation(args)
    },
    mutateReenable: async (args) => {
      await reenableSeriesMutation(args)
    },
    mutateMyDone: (args) => toggleMyDoneMutation(get(args, 'taskId'), get(args, 'myDone')),
    present: {
      alert: presentAlert,
      confirm: presentConfirm,
      toast: presentToast,
      dismiss: () => input.onDismiss(),
    },
  }
}

export function useTaskEditCta(input: UseTaskEditCtaInput): UseTaskEditCta {
  const isPausePending = ref(false)
  const isResumePending = ref(false)
  const isMyDonePending = ref(false)

  const syncPending = () => {
    const pending = input.page.getPending()
    isPausePending.value = get(pending, 'isPausePending')
    isResumePending.value = get(pending, 'isResumePending')
    isMyDonePending.value = get(pending, 'isMyDonePending')
  }
  const unsubscribe = input.page.subscribe(syncPending)
  onUnmounted(unsubscribe)

  const assembled = computed(() => {
    toValue(input.persistViewTick)
    return get(input.page.assemble(toValue(input.pageArgs)), 'cta')
  })

  const flags = computed(() => get(assembled.value, 'flags') as unknown as TaskEditCtaFlags)
  const renderPlan = computed(() => get(assembled.value, 'renderPlan') as TaskEditChromeRenderPlan)
  const myDone = computed(() => get(assembled.value, 'myDone') === true)

  return {
    flags,
    renderPlan,
    myDone,
    archive: () => {
      void get(assembled.value, 'archive')()
    },
    complete: () => {
      void get(assembled.value, 'complete')()
    },
    delete: () => {
      void get(assembled.value, 'delete')()
    },
    unarchive: () => {
      void get(assembled.value, 'unarchive')()
    },
    pause: () => {
      void get(assembled.value, 'pause')()
    },
    resume: () => {
      void get(assembled.value, 'resume')()
    },
    toggleMyDone: async (next) => {
      await get(assembled.value, 'toggleMyDone')(next)
    },
    isPausePending,
    isResumePending,
    isMyDonePending,
  }
}
