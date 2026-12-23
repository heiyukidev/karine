import { useMemo, useSyncExternalStore } from 'react'
import { assign, get } from 'lodash'
import { showToast } from '@/components/ui/toast'
import {
  useArchiveTask,
  useDeleteTask,
  useMarkTaskAsCompleted,
  usePauseSeries,
  useReenableSeries,
  useUnarchiveTask,
} from '@/hooks/tasks'
import { useToggleMyDone } from '@/hooks/taskSharing'
import { presentAlert, presentConfirm } from '@/logic/rnPresent'
import {
  type TaskEditCta,
  type TaskEditCtaPorts,
  type TaskEditPage,
  type TaskEditPageAssembleArgs,
} from '@karine/task-logic/edit'

export type UseTaskEditCtaPortsInput = {
  onDismiss: () => void
}

export type UseTaskEditCtaInput = {
  page: TaskEditPage
  pageArgs: TaskEditPageAssembleArgs
  persistViewTick: unknown
}

export type { TaskEditCta }

export function useTaskEditCtaPorts({ onDismiss }: UseTaskEditCtaPortsInput): TaskEditCtaPorts {
  const archiveTask = useArchiveTask()
  const unarchiveTask = useUnarchiveTask()
  const deleteTask = useDeleteTask()
  const markTaskAsCompleted = useMarkTaskAsCompleted()
  const pauseSeries = usePauseSeries()
  const reenableSeries = useReenableSeries()
  const toggleMyDone = useToggleMyDone()

  return useMemo(
    () => ({
      mutateArchive: archiveTask,
      mutateComplete: markTaskAsCompleted,
      mutateDelete: deleteTask,
      mutateUnarchive: unarchiveTask,
      mutatePause: pauseSeries,
      mutateReenable: reenableSeries,
      mutateMyDone: toggleMyDone,
      present: {
        alert: presentAlert,
        confirm: presentConfirm,
        toast: showToast,
        dismiss: onDismiss,
      },
    }),
    [archiveTask, deleteTask, markTaskAsCompleted, onDismiss, pauseSeries, reenableSeries, toggleMyDone, unarchiveTask],
  )
}

export function useTaskEditCta({ page, pageArgs, persistViewTick }: UseTaskEditCtaInput): TaskEditCta {
  const pending = useSyncExternalStore(page.subscribe, page.getPending, page.getPending)
  const assembled = useMemo(() => get(page.assemble(pageArgs), 'cta'), [pageArgs, persistViewTick, page])

  return assign({}, assembled, pending)
}
