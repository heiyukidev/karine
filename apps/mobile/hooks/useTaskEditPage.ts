import { useCallback, useMemo, useRef } from 'react'
import { assign, get } from 'lodash'
import { useTaskEditPersistPorts, useTaskForm } from '@/hooks/useTaskForm'
import { useTaskEditCta, useTaskEditCtaPorts } from '@/hooks/useTaskEditCta'
import type { TaskEditLeaveBeforeRemoveEvent, TaskEditLeavePresentAlert } from '@karine/task-logic/persist'
import { createTaskEditPage, type ShareStateQueryStatus, type TaskEditCtaPorts } from '@karine/task-logic/edit'
import type { ShareState } from '@/hooks/taskSharing'
import type { ConvexTask } from '@/hooks/tasks'

export type UseTaskEditPageInput = {
  taskId: string
  loaded: { formRow: ConvexTask | null; seriesHead: ConvexTask | null }
  isLoadingTaskById: boolean
  shareQuery: { shareState: ShareState | null; status: ShareStateQueryStatus }
  currentUserId?: string | null
  unarchiveScope: unknown
  navigateAway: () => void
  presentAlert: TaskEditLeavePresentAlert
  subscribeBeforeRemove: (handler: (event: TaskEditLeaveBeforeRemoveEvent) => void) => () => void
}

export function useTaskEditPage(input: UseTaskEditPageInput) {
  const attemptLeaveRef = useRef<() => Promise<boolean>>(async () => false)
  const onDismiss = useCallback(() => {
    void attemptLeaveRef.current()
  }, [])
  const persistPorts = useTaskEditPersistPorts()
  const ctaPorts = useTaskEditCtaPorts({
    onDismiss,
  })
  // CTA mutators are new function identities each render; keep persist stable so
  // useTaskForm opened/note/share effects do not re-fire into a max-update-depth loop.
  const ctaPortsRef = useRef(ctaPorts)
  ctaPortsRef.current = ctaPorts
  const stableCtaPorts = useMemo((): TaskEditCtaPorts => {
    return {
      mutateArchive: (args) => ctaPortsRef.current.mutateArchive(args),
      mutateComplete: (args) => ctaPortsRef.current.mutateComplete(args),
      mutateDelete: (args) => ctaPortsRef.current.mutateDelete(args),
      mutateUnarchive: (args) => ctaPortsRef.current.mutateUnarchive(args),
      mutatePause: (args) => ctaPortsRef.current.mutatePause(args),
      mutateReenable: (args) => ctaPortsRef.current.mutateReenable(args),
      mutateMyDone: (args) => ctaPortsRef.current.mutateMyDone(args),
      present: {
        alert: (title, message) => ctaPortsRef.current.present.alert(title, message),
        confirm: (confirm) => ctaPortsRef.current.present.confirm(confirm),
        toast: (message) => ctaPortsRef.current.present.toast(message),
        dismiss: () => ctaPortsRef.current.present.dismiss(),
      },
    }
  }, [])
  const page = useMemo(
    () =>
      createTaskEditPage({
        persist: persistPorts,
        cta: stableCtaPorts,
      }),
    [persistPorts, stableCtaPorts],
  )
  const formRow = get(input, ['loaded', 'formRow']) ?? null
  const seriesHead = get(input, ['loaded', 'seriesHead']) ?? null
  const pageArgs = useMemo(
    () => ({
      formRow,
      seriesHead,
      shareQuery: input.shareQuery,
      currentUserId: input.currentUserId,
      unarchiveScope: input.unarchiveScope,
      taskId: input.taskId,
    }),
    [formRow, input.currentUserId, input.shareQuery, input.taskId, input.unarchiveScope, seriesHead],
  )
  const sessionView = useMemo(() => page.assemble(pageArgs), [pageArgs, page])
  const shareRole = get(sessionView, 'shareRole')
  const showShare = get(sessionView, 'showShare') === true
  const taskForm = useTaskForm({
    taskId: input.taskId,
    task: formRow,
    isLoadingTaskById: input.isLoadingTaskById,
    persist: page.persist,
    navigateAway: input.navigateAway,
    presentAlert: input.presentAlert,
    subscribeBeforeRemove: input.subscribeBeforeRemove,
    shareRole,
    shareStateStatus: get(input, ['shareQuery', 'status']),
    shareState: get(input, ['shareQuery', 'shareState']),
  })
  const { isRecurrenceDirty, attemptLeave } = taskForm
  attemptLeaveRef.current = attemptLeave
  const cta = useTaskEditCta({
    page,
    pageArgs,
    persistViewTick: isRecurrenceDirty,
  })

  return assign({}, cta, {
    taskForm,
    shareRole,
    showShare,
    seriesHead,
    shareQuery: input.shareQuery,
  })
}
