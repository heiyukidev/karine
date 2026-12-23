import { useAuth } from '@clerk/clerk-expo'
import { api } from '@convex/api'
import type { TaskLane, WatchQuery } from '@karine/device-copy'
import { TagStatus, TaskStatus } from '@karine/types'
import { useConvexAuth, useQuery } from 'convex/react'
import { useGlobalSearchParams } from 'expo-router'
import { assign, get } from 'lodash'
import { useEffect, useRef } from 'react'

import { useDeviceCopyWatch, useOrgDeviceCopy, useScopedDeviceCopy } from '@/hooks/deviceCopy'
import { useClockQuery } from '@/hooks/queryClock'
import { resolvedRouteParam } from '@/logic/routeParams'
import type { TaskListQueryArgs } from '@/logic/taskListSurface'

/**
 * The one live-load adapter between Convex and the Device copy. It owns who Convex answers for,
 * the args each list query is asked with, when a query is skipped, and every hydrate. Screens
 * watch the Device copy; they never decide whether an answer may reach it.
 *
 * Convex answers a caller it cannot name (signed out, or a session whose token no longer refreshes)
 * with `[]`, not an error, and a load is the whole truth for the rows it covers. So an answer is
 * asked for, and loaded into, the live caller's own copy only: never a signed-out answer, never one
 * asked as another User.
 */

/**
 * Who Convex answers for: the Clerk User while Convex holds their session. Null signed out, with a
 * token that no longer refreshes, or while Clerk names no User — even when the Device copy still
 * shows the last User's rows.
 */
export const useLiveCaller = (): string | null => {
  const { userId } = useAuth()
  const { isAuthenticated } = useConvexAuth()
  return isAuthenticated && userId ? userId : null
}

/**
 * The answer as the caller's own: an answer already on hand when the caller changed was asked as
 * someone else, so it reads as unanswered until a new one arrives.
 */
const useCallersAnswer = <T>(caller: string | null, data: T | undefined): T | undefined => {
  const last = useRef<{ caller: string | null; data: T | undefined; stale: T | undefined }>({
    caller,
    data: undefined,
    stale: undefined,
  })
  const prev = last.current
  const stale = prev.caller !== caller ? prev.data : prev.stale === data ? prev.stale : undefined
  last.current = { caller, data, stale }
  return data === stale ? undefined : data
}

const listArgs = (query: TaskListQueryArgs) => {
  if (query.orgId) {
    return {
      orgId: query.orgId,
      status: query.status,
      tagIds: query.tagIds,
      teamIds: query.teamIds,
      skipDueDateFilter: query.skipDueDateFilter,
    }
  }
  return assign(
    {},
    query.teamIds ? { teamIds: query.teamIds } : {},
    query.status ? { status: query.status } : {},
    query.tagIds ? { tagIds: query.tagIds } : {},
    query.skipDueDateFilter ? { skipDueDateFilter: query.skipDueDateFilter } : {},
  )
}

const useLiveLists = (caller: string | null, args: { orgId?: string }) =>
  useCallersAnswer(caller, useQuery(api.teams.listForCurrentUser, caller ? args : 'skip'))

const useLiveTags = (caller: string | null) =>
  useCallersAnswer(caller, useQuery(api.tags.listForCurrentUser, caller ? { status: TagStatus.active } : 'skip'))

const useRouteOrgId = (): string => resolvedRouteParam(useGlobalSearchParams<{ orgId: string }>().orgId)

/**
 * Loads one Task lane into the caller's Device copy: the List query, or the Shared Inbox query
 * for its own lane. Lists and Tags ride along once they have answered; until then the copy keeps
 * its own. Returns whether the lane has the caller's live answer.
 */
export const useLaneLoad = (lane: TaskLane): { liveResolved: boolean } => {
  const caller = useLiveCaller()
  const copy = useScopedDeviceCopy(caller ?? '', useRouteOrgId())
  const asking = caller !== null && lane.query !== 'skip'
  const isSharedInbox = lane.dataSource === 'sharedInbox'
  const listData = useCallersAnswer(
    caller,
    useClockQuery(
      api.tasks.listForCurrentUser,
      asking && !isSharedInbox ? listArgs(lane.query as TaskListQueryArgs) : 'skip',
    ),
  )
  const inboxData = useCallersAnswer(
    caller,
    useQuery(
      api.taskSharing.listSharedInboxForCurrentUser,
      asking && isSharedInbox ? { status: get(lane.query, 'status', TaskStatus.active) } : 'skip',
    ),
  )
  const lists = useLiveLists(caller, {})
  const tags = useLiveTags(caller)

  useEffect(() => {
    if (!asking) return
    const loadedAt = Date.now()
    if (isSharedInbox) {
      if (inboxData !== undefined) copy.hydrate({ lane, loadedAt, tasks: inboxData })
      return
    }
    if (listData !== undefined) copy.hydrate({ lane, loadedAt, tasks: listData, lists, tags })
  }, [asking, copy, inboxData, isSharedInbox, lane, listData, lists, tags])

  return { liveResolved: isSharedInbox ? inboxData !== undefined : listData !== undefined }
}

/**
 * The org shell's load: every Task the caller can access (active, completed, archived), every
 * List and every active Tag, into the caller's copy of the route's org, once all five have
 * answered. Shared Inbox stays off this path.
 */
export const useOrgLoad = (): void => {
  const caller = useLiveCaller()
  const orgId = useRouteOrgId()
  const copy = useScopedDeviceCopy(caller ?? '', orgId)
  const asking = caller !== null && orgId !== ''
  const tasksArgs = (status: TaskStatus) => (asking ? { orgId, status } : ('skip' as const))
  const activeTasks = useCallersAnswer(
    caller,
    useClockQuery(api.tasks.listForCurrentUser, tasksArgs(TaskStatus.active)),
  )
  const completedTasks = useCallersAnswer(
    caller,
    useClockQuery(api.tasks.listForCurrentUser, tasksArgs(TaskStatus.completed)),
  )
  const archivedTasks = useCallersAnswer(
    caller,
    useClockQuery(api.tasks.listForCurrentUser, tasksArgs(TaskStatus.archived)),
  )
  const lists = useLiveLists(asking ? caller : null, { orgId })
  const tags = useLiveTags(asking ? caller : null)

  useEffect(() => {
    if (!asking) return
    if (
      activeTasks === undefined ||
      completedTasks === undefined ||
      archivedTasks === undefined ||
      lists === undefined ||
      tags === undefined
    ) {
      return
    }
    copy.hydrate({
      lane: { dataSource: 'listForCurrentUser', query: { orgId } },
      loadedAt: Date.now(),
      tasks: [...activeTasks, ...completedTasks, ...archivedTasks],
      lists,
      tags,
    })
  }, [activeTasks, archivedTasks, asking, completedTasks, copy, lists, orgId, tags])
}

export type ConvexTeam = NonNullable<ReturnType<typeof useQuery<typeof api.teams.listForCurrentUser>>>[number]
export type ConvexTag = NonNullable<ReturnType<typeof useQuery<typeof api.tags.listForCurrentUser>>>[number]
type CatalogRow = { lists: ConvexTeam; tags: ConvexTag }
export type CatalogKind = keyof CatalogRow

const useLiveCatalogRows = <K extends CatalogKind>(
  kind: K,
): { caller: string | null; live: CatalogRow[K][] | undefined } => {
  const caller = useLiveCaller()
  const lists = useLiveLists(kind === 'lists' ? caller : null, {})
  const tags = useLiveTags(kind === 'tags' ? caller : null)
  return { caller, live: (kind === 'lists' ? lists : tags) as CatalogRow[K][] | undefined }
}

/**
 * Lists or Tags for pickers and titles: the server's while Convex answers for the caller (none,
 * loading, until it does), the Device copy's otherwise, where the server has no answer to give.
 */
export const useShownCatalog = <K extends CatalogKind>(kind: K): { rows: CatalogRow[K][]; isLoading: boolean } => {
  const { caller, live } = useLiveCatalogRows(kind)
  const held = useDeviceCopyWatch(useOrgDeviceCopy(), { type: kind } as WatchQuery) as CatalogRow[K][]
  if (caller === null) return { rows: held, isLoading: false }
  return { rows: live ?? (NO_ROWS as CatalogRow[K][]), isLoading: live === undefined }
}

const NO_ROWS: never[] = []

/**
 * Lists or Tags as the Device copy shows them: the server's rows over the copy's (the copy's
 * while the server has not answered), with unsent Create ids, Pending edits and deletes.
 */
export const useCatalogWatch = <K extends CatalogKind>(kind: K): { rows: CatalogRow[K][]; isLoading: boolean } => {
  const { caller, live } = useLiveCatalogRows(kind)
  const rows = useDeviceCopyWatch(useOrgDeviceCopy(), { type: kind, live } as WatchQuery) as CatalogRow[K][]
  return { rows, isLoading: caller !== null && live === undefined }
}
