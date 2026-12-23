import { assign, get, includes, isPlainObject } from 'lodash'
import { DUE_BEFORE_TOMORROW } from './dueScheduling'
import { ALL_DATE_BUCKETS, NEXT_7_DAYS, TODAY_BUCKETS, type PipelineConfig } from './taskPipeline'

export type TaskListPipelineKind = 'today' | 'next7Days' | 'allDates' | 'flat'

export type TaskListKind =
  | 'today'
  | 'next7Days'
  | 'archived'
  | 'completed'
  | 'sharedInbox'
  | 'inbox'
  | 'tag'
  | 'team'
  | 'dashboard'
  | 'allDates'

export type TaskListDataSource = 'listForCurrentUser' | 'sharedInbox'

export type TaskListChrome = 'web' | 'mobile'

export type TaskListView = 'bucketed' | 'flat'

export type TaskListSurface = {
  title?: string
  emptyTitle?: string
  emptyMessage?: string
  skipDueDateFilter: boolean
  pipelineKind: TaskListPipelineKind
  view: TaskListView
  dataSource: TaskListDataSource
  canAddTask: boolean
}

type TaskListSurfaceFacts = {
  pipelineKind?: TaskListPipelineKind
  skipDueDateFilter: boolean
  dataSource: TaskListDataSource
  title?: string
}

const PIPELINE_BY_KIND: Record<TaskListPipelineKind, PipelineConfig> = {
  today: { buckets: TODAY_BUCKETS, filters: [DUE_BEFORE_TOMORROW] },
  next7Days: { filters: [NEXT_7_DAYS.match], flat: true },
  allDates: { buckets: ALL_DATE_BUCKETS },
  flat: { flat: true },
}

const SURFACE_FACTS_BY_KIND: Record<TaskListKind, TaskListSurfaceFacts> = {
  today: {
    pipelineKind: 'today',
    skipDueDateFilter: true,
    dataSource: 'listForCurrentUser',
    title: 'Today',
  },
  next7Days: {
    pipelineKind: 'next7Days',
    skipDueDateFilter: true,
    dataSource: 'listForCurrentUser',
    title: 'Next 7 days',
  },
  archived: {
    skipDueDateFilter: false,
    dataSource: 'listForCurrentUser',
    title: 'Archive',
  },
  completed: {
    skipDueDateFilter: false,
    dataSource: 'listForCurrentUser',
    title: 'Completed',
  },
  sharedInbox: {
    skipDueDateFilter: false,
    dataSource: 'sharedInbox',
    title: 'Shared Inbox',
  },
  inbox: {
    pipelineKind: 'allDates',
    skipDueDateFilter: false,
    dataSource: 'listForCurrentUser',
    title: 'Inbox',
  },
  tag: {
    pipelineKind: 'allDates',
    skipDueDateFilter: false,
    dataSource: 'listForCurrentUser',
  },
  team: {
    pipelineKind: 'allDates',
    skipDueDateFilter: false,
    dataSource: 'listForCurrentUser',
  },
  dashboard: {
    pipelineKind: 'allDates',
    skipDueDateFilter: false,
    dataSource: 'listForCurrentUser',
  },
  allDates: {
    pipelineKind: 'allDates',
    skipDueDateFilter: false,
    dataSource: 'listForCurrentUser',
  },
}

const WEB_EMPTY = 'You have nothing here, go out and enjoy nature.'
const SHARED_INBOX_EMPTY = 'Nothing shared with you yet'

const EMPTY_BY_KIND_MOBILE: Partial<Record<TaskListKind, string>> = {
  today: 'No tasks for today',
  next7Days: 'No tasks in the next 7 days',
  archived: 'No archived tasks',
  completed: 'No completed tasks',
  sharedInbox: SHARED_INBOX_EMPTY,
  tag: 'No tasks with this tag',
}

const VIEW_BY_KIND_MOBILE: Partial<Record<TaskListKind, TaskListView>> = {
  today: 'bucketed',
  next7Days: 'flat',
  archived: 'flat',
  completed: 'flat',
  sharedInbox: 'flat',
  tag: 'bucketed',
  dashboard: 'bucketed',
  team: 'bucketed',
}

const NO_ADD_KINDS: readonly TaskListKind[] = ['archived', 'completed', 'sharedInbox']
const FLAT_PIPELINE_KINDS: readonly TaskListKind[] = ['archived', 'completed', 'sharedInbox']

export function resolveTaskListPipelineConfig(kind: TaskListPipelineKind): PipelineConfig {
  return get(PIPELINE_BY_KIND, kind, PIPELINE_BY_KIND.allDates)
}

function resolveTaskListSurfaceFacts(kind: TaskListKind): TaskListSurfaceFacts {
  return get(SURFACE_FACTS_BY_KIND, kind, SURFACE_FACTS_BY_KIND.allDates)
}

function resolvePipelineKind(
  kind: TaskListKind,
  chrome: TaskListChrome,
  facts: TaskListSurfaceFacts,
): TaskListPipelineKind {
  const shared = get(facts, 'pipelineKind')
  if (chrome === 'web') return shared ?? 'allDates'
  if (shared) return shared
  if (includes(FLAT_PIPELINE_KINDS, kind)) return 'flat'
  return 'allDates'
}

function resolveView(kind: TaskListKind, chrome: TaskListChrome): TaskListView {
  if (chrome === 'web') return kind === 'next7Days' ? 'flat' : 'bucketed'
  return get(VIEW_BY_KIND_MOBILE, kind, 'bucketed')
}

const WEB_INBOX_EMPTY_TITLE = 'All tasks are completed'
const WEB_INBOX_EMPTY_MESSAGE = 'Take it easy'

function resolveEmptyTitle(kind: TaskListKind, chrome: TaskListChrome): string | undefined {
  if (chrome === 'web' && kind === 'inbox') return WEB_INBOX_EMPTY_TITLE
  return undefined
}

function resolveEmptyMessage(kind: TaskListKind, chrome: TaskListChrome): string | undefined {
  if (chrome === 'web' && kind === 'inbox') return WEB_INBOX_EMPTY_MESSAGE
  if (chrome === 'web') return kind === 'sharedInbox' ? SHARED_INBOX_EMPTY : WEB_EMPTY
  return get(EMPTY_BY_KIND_MOBILE, kind)
}

export function resolveTaskListSurface(kind: TaskListKind, chrome: TaskListChrome): TaskListSurface {
  const facts = resolveTaskListSurfaceFacts(kind)
  return {
    title: get(facts, 'title'),
    emptyTitle: resolveEmptyTitle(kind, chrome),
    emptyMessage: resolveEmptyMessage(kind, chrome),
    skipDueDateFilter: get(facts, 'skipDueDateFilter'),
    pipelineKind: resolvePipelineKind(kind, chrome, facts),
    view: resolveView(kind, chrome),
    dataSource: get(facts, 'dataSource'),
    canAddTask: !includes(NO_ADD_KINDS, kind),
  }
}

export type BoundTaskListSurface<Query> = TaskListSurface & {
  pipelineConfig: PipelineConfig
  query: Query
}

const withSkipDueDateFilterQuery = <Query>(query: Query, skipDueDateFilter: boolean): Query => {
  if (!skipDueDateFilter || !isPlainObject(query)) {
    return query
  }
  return assign({}, query, { skipDueDateFilter: true }) as Query
}

export function bindTaskListSurface<Query>(
  kind: TaskListKind,
  chrome: TaskListChrome,
  queryFrom: (surface: TaskListSurface) => Query,
): BoundTaskListSurface<Query> {
  const surface = resolveTaskListSurface(kind, chrome)
  return assign({}, surface, {
    pipelineConfig: resolveTaskListPipelineConfig(get(surface, 'pipelineKind')),
    query: withSkipDueDateFilterQuery(queryFrom(surface), get(surface, 'skipDueDateFilter')),
  })
}
