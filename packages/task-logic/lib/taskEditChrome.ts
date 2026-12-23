import { compact, filter, get, map, trim } from 'lodash'
import { ExternalTaskSourceKind, type Task } from '@karine/types'

export type ShareStateQueryStatus = 'idle' | 'pending' | 'success' | 'error'

export type TaskEditShareRole = {
  isOwner: boolean
  isDelegate: boolean
  isShareChromeAvailable: boolean
  isShareStatePending: boolean
}

export const deriveShareStateQueryStatus = (args: {
  taskId: string | undefined
  skipped: boolean
  hasError: boolean
  hasData: boolean
}): ShareStateQueryStatus => {
  if (!args.taskId || args.skipped) return 'idle'
  if (args.hasError) return 'error'
  if (args.hasData) return 'success'
  return 'pending'
}

const isShareStateQueryPending = (status: ShareStateQueryStatus): boolean => status === 'pending'

const isTaskOwnerFromIds = (taskOwnerId?: string | null, currentUserId?: string | null): boolean => {
  const ownerId = trim(taskOwnerId ?? '')
  const userId = trim(currentUserId ?? '')
  return ownerId !== '' && userId !== '' && ownerId === userId
}

const resolveTaskEditShareRole = (args: {
  status: ShareStateQueryStatus
  shareState: { isOwner?: boolean; canDelegateEdit?: boolean } | null
  taskOwnerId?: string | null
  currentUserId?: string | null
}): TaskEditShareRole => {
  if (args.status === 'pending') {
    return {
      isOwner: false,
      isDelegate: false,
      isShareChromeAvailable: false,
      isShareStatePending: true,
    }
  }

  if (args.status === 'error') {
    return {
      isOwner: isTaskOwnerFromIds(args.taskOwnerId, args.currentUserId),
      isDelegate: false,
      isShareChromeAvailable: false,
      isShareStatePending: false,
    }
  }

  if (args.status === 'success' && args.shareState) {
    return {
      isOwner: args.shareState.isOwner === true,
      isDelegate: args.shareState.canDelegateEdit === true,
      isShareChromeAvailable: true,
      isShareStatePending: false,
    }
  }

  return {
    isOwner: false,
    isDelegate: false,
    isShareChromeAvailable: false,
    isShareStatePending: false,
  }
}

export const resolveShareStateQueryView = <TShareState>(args: {
  taskId: string | undefined
  skipped: boolean
  data: TShareState | undefined
  error: Error | null | undefined
}) => {
  const status = deriveShareStateQueryStatus({
    taskId: args.taskId,
    skipped: args.skipped,
    hasError: Boolean(args.error),
    hasData: args.data !== undefined,
  })

  return {
    shareState: args.data ?? null,
    status,
    isLoading: isShareStateQueryPending(status),
    error: args.error ?? null,
  }
}

export type TaskEditShareState = {
  isOwner?: boolean
  canDelegateEdit?: boolean
  myDoneCount?: number
  totalDelegateCount?: number
  myMembership?: {
    teamId?: string | null
    myDoneAt?: number
  } | null
} | null

type TaskEditShareTask =
  | (Partial<Pick<Task, 'status' | 'externalSource'>> & {
      ownerId?: string | null
    })
  | null

export const isGoogleLockedTask = (task?: TaskEditShareTask): boolean =>
  get(task, ['externalSource', 'kind']) === ExternalTaskSourceKind.GoogleEvent

const canShowTaskEditShare = (shareRole: TaskEditShareRole, task?: TaskEditShareTask): boolean =>
  get(shareRole, 'isOwner') === true && get(shareRole, 'isShareStatePending') !== true && !isGoogleLockedTask(task)

export const assembleTaskEditShare = (input: {
  shareStateStatus: ShareStateQueryStatus
  shareState: TaskEditShareState
  task?: TaskEditShareTask
  currentUserId?: string | null
}): { shareRole: TaskEditShareRole; showShare: boolean } => {
  const shareRole = resolveTaskEditShareRole({
    status: input.shareStateStatus,
    shareState: input.shareState,
    taskOwnerId: get(input, ['task', 'ownerId']),
    currentUserId: get(input, 'currentUserId'),
  })
  return {
    shareRole,
    showShare: canShowTaskEditShare(shareRole, get(input, 'task')),
  }
}

export type TaskEditChromeOverflowItem = 'archive' | 'unarchive' | 'end' | 'resume' | 'delete'

export type TaskEditChromeToolbarRow =
  | { kind: 'delegateCounts'; marked: number; total: number }
  | { kind: 'complete' }
  | { kind: 'archive' }
  | { kind: 'unarchive' }
  | { kind: 'delete' }

export type TaskEditChromeRenderInput = {
  googleSyncBanner: string | null
  showComplete: boolean
  showOwnerOnlyEditChrome: boolean
  showMyDone: boolean
  showPlaceOnList: boolean
  showTeamSelector: boolean
  showRecurrenceDiscard: boolean
  headerTrailing: 'save' | 'share' | 'empty'
  headerDelegateLabel: string | null
  headerDelegateCounts: { marked: number; total: number } | null
  isGoogleTask: boolean
  canEditDateTime: boolean
  dateLockedAlert: { title: string; body: string } | null
  allowClearRecurrence: boolean
  showArchive: boolean
  showUnarchive: boolean
  showEnd: boolean
  showResume: boolean
  showDelete: boolean
  hasBaseTaskId: boolean
}

export type TaskEditChromeRow =
  | { kind: 'googleSyncBanner'; copy: string }
  | { kind: 'title'; showComplete: boolean }
  | { kind: 'attachments' }
  | { kind: 'tags' }
  | { kind: 'priority' }
  | { kind: 'reminders' }
  | { kind: 'habitThread' }
  | { kind: 'description' }
  | { kind: 'myDone' }
  | { kind: 'placeOnList' }
  | { kind: 'dueChip'; showEnd: boolean; showResume: boolean }
  | { kind: 'overflowChip'; items: TaskEditChromeOverflowItem[] }
  | { kind: 'teamSelector' }
  | TaskEditChromeToolbarRow

export type TaskEditChromeGroupId = 'toolbar' | 'banner' | 'fields' | 'outcomes' | 'chips'

export type TaskEditChromeGroup = {
  id: TaskEditChromeGroupId
  rows: TaskEditChromeRow[]
}

export type TaskEditChromeHeaderPlan = {
  title: string
  trailing: 'save' | 'share' | 'empty'
  showDiscard: boolean
}

export type TaskEditChromeFieldLock = {
  isGoogleTask: boolean
  canEditDateTime: boolean
  dateLockedAlert: { title: string; body: string } | null
  allowClearRecurrence: boolean
}

export type TaskEditChromeRenderPlan = {
  header: TaskEditChromeHeaderPlan
  groups: TaskEditChromeGroup[]
  overlays: {
    placeSheet: boolean
  }
  fieldLock: TaskEditChromeFieldLock
}

const OVERFLOW_FLAG_ITEMS: ReadonlyArray<{
  flag: 'showArchive' | 'showUnarchive' | 'showEnd' | 'showResume' | 'showDelete'
  item: TaskEditChromeOverflowItem
}> = [
  { flag: 'showArchive', item: 'archive' },
  { flag: 'showUnarchive', item: 'unarchive' },
  { flag: 'showEnd', item: 'end' },
  { flag: 'showResume', item: 'resume' },
  { flag: 'showDelete', item: 'delete' },
]

const TOOLBAR_FLAG_ITEMS: ReadonlyArray<{
  flag: 'showComplete' | 'showArchive' | 'showUnarchive' | 'showDelete'
  item: Exclude<TaskEditChromeToolbarRow, { kind: 'delegateCounts' }>
}> = [
  { flag: 'showComplete', item: { kind: 'complete' } },
  { flag: 'showArchive', item: { kind: 'archive' } },
  { flag: 'showUnarchive', item: { kind: 'unarchive' } },
  { flag: 'showDelete', item: { kind: 'delete' } },
]

const presentRows = (rows: Array<TaskEditChromeRow | null>): TaskEditChromeRow[] =>
  filter(rows, (row): row is TaskEditChromeRow => row != null)

const presentGroup = (id: TaskEditChromeGroupId, rows: Array<TaskEditChromeRow | null>): TaskEditChromeGroup | null => {
  const present = presentRows(rows)
  return present.length > 0 ? { id, rows: present } : null
}

const resolveChromeHeaderTitle = (headerDelegateLabel: string | null): string => {
  const label = trim(headerDelegateLabel ?? '')
  return label !== '' ? label : 'Edit task'
}

export const assembleTaskEditChromeRenderPlan = (input: TaskEditChromeRenderInput): TaskEditChromeRenderPlan => {
  const overflowItems = map(
    filter(OVERFLOW_FLAG_ITEMS, ({ flag }) => get(input, flag) === true),
    'item',
  )
  const headerDelegateCounts = get(input, 'headerDelegateCounts')
  const toolbarRows = presentRows([
    headerDelegateCounts
      ? {
          kind: 'delegateCounts' as const,
          marked: get(headerDelegateCounts, 'marked'),
          total: get(headerDelegateCounts, 'total'),
        }
      : null,
    ...map(
      filter(TOOLBAR_FLAG_ITEMS, ({ flag }) => get(input, flag) === true),
      'item',
    ),
  ])
  const bannerCopy = get(input, 'googleSyncBanner')
  const groups = compact([
    presentGroup('toolbar', toolbarRows),
    presentGroup('banner', [bannerCopy ? { kind: 'googleSyncBanner', copy: bannerCopy } : null]),
    presentGroup('fields', [
      { kind: 'title', showComplete: get(input, 'showComplete') === true },
      {
        kind: 'dueChip',
        showEnd: get(input, 'showEnd') === true,
        showResume: get(input, 'showResume') === true,
      },
      get(input, 'showTeamSelector') === true ? { kind: 'teamSelector' } : null,
      get(input, 'showOwnerOnlyEditChrome') === true ? { kind: 'priority' } : null,
      { kind: 'tags' },
      { kind: 'description' },
      { kind: 'attachments' },
      get(input, 'showOwnerOnlyEditChrome') === true ? { kind: 'reminders' } : null,
      get(input, 'showOwnerOnlyEditChrome') === true && get(input, 'isGoogleTask') !== true
        ? { kind: 'habitThread' }
        : null,
    ]),
    presentGroup('outcomes', [
      get(input, 'showMyDone') === true ? { kind: 'myDone' } : null,
      get(input, 'showPlaceOnList') === true ? { kind: 'placeOnList' } : null,
    ]),
    presentGroup('chips', [overflowItems.length > 0 ? { kind: 'overflowChip', items: overflowItems } : null]),
  ])

  return {
    header: {
      title: resolveChromeHeaderTitle(get(input, 'headerDelegateLabel')),
      trailing: get(input, 'headerTrailing'),
      showDiscard: get(input, 'showRecurrenceDiscard') === true,
    },
    groups,
    overlays: {
      placeSheet: get(input, 'showPlaceOnList') === true && get(input, 'hasBaseTaskId') === true,
    },
    fieldLock: {
      isGoogleTask: get(input, 'isGoogleTask') === true,
      canEditDateTime: get(input, 'canEditDateTime') === true,
      dateLockedAlert: get(input, 'dateLockedAlert'),
      allowClearRecurrence: get(input, 'allowClearRecurrence') !== false,
    },
  }
}
