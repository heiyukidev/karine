import { assign, clone, isEmpty, map, trim } from 'lodash'

import {
  planTasksDrawerDelete,
  tasksDrawerLeaveIntent,
  type TasksDrawerDeleteConfirmButton,
  type TasksDrawerDeletedRow,
  type TasksDrawerLeaveIntent,
  type TasksDrawerSelectedList,
} from './tasksDrawerSelectedList'

const ERROR_TITLE = 'Error'

const DELETE_CHROME_COPY = {
  list: { toast: 'List deleted successfully', error: 'Failed to delete list' },
  tag: { toast: 'Tag deleted successfully', error: 'Failed to delete tag' },
  filter: { toast: 'Filter deleted successfully', error: 'Failed to delete filter' },
} as const

export type TasksDrawerDeleteChromeWrite = { kind: 'skip' } | { kind: 'done' }

export type TasksDrawerDeleteConfirmChromeButton = TasksDrawerDeleteConfirmButton & { role: 'cancel' | 'confirm' }

export type TasksDrawerDeleteConfirm = {
  title: string
  body: string
  buttons: TasksDrawerDeleteConfirmChromeButton[]
}

export type TasksDrawerDeletePresent = {
  alert: (title: string, message: string) => void
  confirm: (confirm: TasksDrawerDeleteConfirm) => Promise<boolean>
  toast: (message: string) => void
  navigate: (leave: TasksDrawerLeaveIntent) => void
}

export type TasksDrawerDeleteChromeContext = {
  orgId: string
  selected?: TasksDrawerSelectedList | null
  inboxTeamId?: string | null
}

export type TasksDrawerDeleteChrome = {
  deleteList: (
    input: TasksDrawerDeleteChromeContext & {
      teamId: string
      write: (presented: { teamId: string }) => Promise<unknown>
    },
  ) => Promise<TasksDrawerDeleteChromeWrite>
  deleteTag: (
    input: TasksDrawerDeleteChromeContext & {
      tagId: string
      write: (presented: { tagId: string }) => Promise<unknown>
    },
  ) => Promise<TasksDrawerDeleteChromeWrite>
  deleteFilter: (
    input: TasksDrawerDeleteChromeContext & {
      dashboardId: string
      write: (presented: { dashboardId: string }) => Promise<unknown>
    },
  ) => Promise<TasksDrawerDeleteChromeWrite>
}

const SKIP: TasksDrawerDeleteChromeWrite = { kind: 'skip' }
const DONE: TasksDrawerDeleteChromeWrite = { kind: 'done' }

const messageFromError = (err: unknown, fallback: string): string => (err instanceof Error ? err.message : fallback)

const confirmButtonRole = (button: TasksDrawerDeleteConfirmButton): 'cancel' | 'confirm' =>
  button.style === 'destructive' ? 'confirm' : 'cancel'

export const createTasksDrawerDeleteChrome = ({
  present,
}: {
  present: TasksDrawerDeletePresent
}): TasksDrawerDeleteChrome => {
  const runDelete = async ({
    deleted,
    context,
    write,
    copy,
  }: {
    deleted: TasksDrawerDeletedRow
    context: TasksDrawerDeleteChromeContext
    write: () => Promise<unknown>
    copy: { toast: string; error: string }
  }): Promise<TasksDrawerDeleteChromeWrite> => {
    const plan = planTasksDrawerDelete({
      deleted,
      selected: context.selected ?? null,
      inboxTeamId: context.inboxTeamId ?? null,
    })
    const confirmed = await present.confirm({
      title: plan.title,
      body: plan.message,
      buttons: map(plan.buttons, (button) => assign(clone(button), { role: confirmButtonRole(button) })),
    })
    if (!confirmed) return SKIP
    try {
      await write()
    } catch (err) {
      present.alert(ERROR_TITLE, messageFromError(err, copy.error))
      return SKIP
    }
    present.toast(copy.toast)
    const orgId = trim(context.orgId)
    if (plan.leave && !isEmpty(orgId)) {
      present.navigate(tasksDrawerLeaveIntent(plan.leave, orgId))
    }
    return DONE
  }

  return {
    deleteList: async ({ teamId, write, ...context }) => {
      const presentedTeamId = trim(teamId)
      if (isEmpty(presentedTeamId)) return SKIP
      return runDelete({
        deleted: { type: 'list', teamId: presentedTeamId },
        context,
        write: () => write({ teamId: presentedTeamId }),
        copy: DELETE_CHROME_COPY.list,
      })
    },
    deleteTag: async ({ tagId, write, ...context }) => {
      const presentedTagId = trim(tagId)
      if (isEmpty(presentedTagId)) return SKIP
      return runDelete({
        deleted: { type: 'tag', tagId: presentedTagId },
        context,
        write: () => write({ tagId: presentedTagId }),
        copy: DELETE_CHROME_COPY.tag,
      })
    },
    deleteFilter: async ({ dashboardId, write, ...context }) => {
      const presentedDashboardId = trim(dashboardId)
      if (isEmpty(presentedDashboardId)) return SKIP
      return runDelete({
        deleted: { type: 'filter', dashboardId: presentedDashboardId },
        context,
        write: () => write({ dashboardId: presentedDashboardId }),
        copy: DELETE_CHROME_COPY.filter,
      })
    },
  }
}
