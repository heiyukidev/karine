import { assign, get } from 'lodash'
import {
  assembleTaskEditShare,
  type ShareStateQueryStatus,
  type TaskEditShareRole,
  type TaskEditShareState,
} from './taskEditChrome'
import {
  createTaskEditCta,
  type TaskEditCta,
  type TaskEditCtaOpened,
  type TaskEditCtaPending,
  type TaskEditCtaPorts,
} from './taskEditCta'
import { createTaskEditPersist, type TaskEditPersistForm, type TaskEditPersistPorts } from './task-edit-persist/live'

export type TaskEditSessionPorts = {
  persist: TaskEditPersistPorts
  cta: TaskEditCtaPorts
  shareRole?: TaskEditShareRole
}

export type TaskEditSessionLoaded = {
  formRow: object | null
  seriesHead: object | null
}

export type TaskEditSessionShareQuery = {
  shareState: TaskEditShareState
  status: ShareStateQueryStatus
}

export type TaskEditSessionAssembleInput = {
  loaded: TaskEditSessionLoaded
  shareQuery: TaskEditSessionShareQuery
  currentUserId?: string | null
  unarchiveScope: unknown
  taskId: string
}

export type TaskEditSessionView = {
  shareRole: TaskEditShareRole
  showShare: boolean
  persist: TaskEditPersistForm
  cta: TaskEditCta
  opened: TaskEditCtaOpened
}

export type TaskEditSession = {
  persist: TaskEditPersistForm
  assemble: (input: TaskEditSessionAssembleInput) => TaskEditSessionView
  getPending: () => TaskEditCtaPending
  subscribe: (onPendingChange: () => void) => () => void
}

export type TaskEditPageAssembleArgs = {
  formRow: object | null
  seriesHead: object | null
  shareQuery: TaskEditSessionShareQuery
  currentUserId?: string | null
  unarchiveScope: unknown
  taskId: string
}

export const toTaskEditPageAssembleInput = (args: TaskEditPageAssembleArgs): TaskEditSessionAssembleInput => {
  const formRow = get(args, 'formRow') ?? null
  return {
    loaded: {
      formRow,
      seriesHead: get(args, 'seriesHead') ?? formRow,
    },
    shareQuery: get(args, 'shareQuery'),
    currentUserId: get(args, 'currentUserId'),
    unarchiveScope: get(args, 'unarchiveScope'),
    taskId: get(args, 'taskId'),
  }
}

export const assembleTaskEditPage = (session: TaskEditSession, args: TaskEditPageAssembleArgs): TaskEditSessionView =>
  session.assemble(toTaskEditPageAssembleInput(args))

export const createTaskEditSession = (ports: TaskEditSessionPorts): TaskEditSession => {
  const persist = createTaskEditPersist(get(ports, 'shareRole'), get(ports, 'persist'))
  const ctaFactory = createTaskEditCta(get(ports, 'cta'))

  return {
    persist,
    getPending: () => ctaFactory.getPending(),
    subscribe: (onPendingChange) => ctaFactory.subscribe(onPendingChange),
    assemble: (input) => {
      const formRow = get(input, ['loaded', 'formRow']) ?? null
      const share = assembleTaskEditShare({
        shareStateStatus: get(input, ['shareQuery', 'status']),
        shareState: get(input, ['shareQuery', 'shareState']),
        task: formRow ?? get(input, ['loaded', 'seriesHead']) ?? null,
        currentUserId: get(input, 'currentUserId'),
      })
      const opened: TaskEditCtaOpened = {
        task: formRow,
        shareState: get(input, ['shareQuery', 'shareState']),
        unarchiveScope: get(input, 'unarchiveScope'),
      }
      return assign({}, share, {
        persist,
        opened,
        cta: ctaFactory.assemble({
          taskId: get(input, 'taskId'),
          shareRole: get(share, 'shareRole'),
          opened,
          isRecurrenceDirty: get(persist.view(), 'isRecurrenceDirty') === true,
        }),
      })
    },
  }
}

export type TaskEditPage = {
  persist: TaskEditPersistForm
  assemble: (args: TaskEditPageAssembleArgs) => TaskEditSessionView
  getPending: () => TaskEditCtaPending
  subscribe: (onPendingChange: () => void) => () => void
}

export const createTaskEditPage = (ports: TaskEditSessionPorts): TaskEditPage => {
  const session = createTaskEditSession(ports)
  return assign(
    {},
    {
      persist: get(session, 'persist'),
      getPending: () => session.getPending(),
      subscribe: (onPendingChange: () => void) => session.subscribe(onPendingChange),
      assemble: (args: TaskEditPageAssembleArgs) => assembleTaskEditPage(session, args),
    },
  )
}
