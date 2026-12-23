import { compact, filter, groupBy, isEqual, join, keys, map, pick, size, take, uniq, uniqBy } from 'lodash'

/** The Task fields a write can change and its Undo can put back (`update_task`'s arguments). */
export const RECEIPT_TASK_FIELDS = [
  'title',
  'description',
  'priority',
  'status',
  'tagIds',
  'dueTime',
  'endTime',
  'teamId',
] as const

export type ReceiptTaskField = (typeof RECEIPT_TASK_FIELDS)[number]

/** Values of the fields one write changed. A field cleared by the write, or empty before it, is `null`. */
export type ReceiptTaskFields = Partial<Record<ReceiptTaskField, string | number | string[] | null>>

/** The tag fields `update_tag` and `archive_tag` change and Undo puts back. */
export type ReceiptTagFields = { title?: string | null; color?: string | null; status?: string | null }

/**
 * One change a write made, as its Receipt (an Activity row's effects) keeps it: enough to say what changed and to put
 * it back. `taskId` is the id the write named (a repeat's occurrence id for one occurrence); `title` is the Task's
 * title after the write. `other` is a change the Receipt names but its Undo cannot revert, kept on older rows.
 */
export type ReceiptEffect =
  | { kind: 'created'; taskId: string; title: string }
  | {
      kind: 'updated'
      taskId: string
      title: string
      before: ReceiptTaskFields
      after: ReceiptTaskFields
      /** The List a move landed on, named when the write was made. */
      teamName?: string
    }
  | { kind: 'completed'; taskId: string; title: string }
  | { kind: 'uncompleted'; taskId: string; title: string }
  | { kind: 'archived'; taskId: string; title: string }
  | { kind: 'unarchived'; taskId: string; title: string }
  | { kind: 'seriesPaused'; taskId: string; title: string }
  | { kind: 'seriesResumed'; taskId: string; title: string }
  /** My Done on a shared Task, `done` as the write left it. */
  | { kind: 'myDoneToggled'; taskId: string; title: string; done: boolean }
  | { kind: 'tagCreated'; tagId: string; name: string }
  | { kind: 'tagChanged'; tagId: string; name: string; before: ReceiptTagFields; after: ReceiptTagFields }
  | { kind: 'listCreated'; teamId: string; name: string }
  | { kind: 'listRenamed'; teamId: string; name: string; before: string }
  | { kind: 'listArchived'; teamId: string; name: string }
  | { kind: 'listUnarchived'; teamId: string; name: string }
  | { kind: 'other'; summary: string }

export type TaskReceiptEffect = Extract<ReceiptEffect, { taskId: string }>
type TagReceiptEffect = Extract<ReceiptEffect, { tagId: string }>
type ListReceiptEffect = Extract<ReceiptEffect, { teamId: string }>
type UpdatedEffect = Extract<ReceiptEffect, { kind: 'updated' }>

/** A Task as Undo finds it now: gone, or its status and the fields Undo may put back. */
export type ReceiptTaskNow = { status: string; fields: ReceiptTaskFields } | null

/** What Undo finds now of everything a write touched, keyed by id. A missing or null entry is gone. */
export type ReceiptNow = {
  tasks: Readonly<Record<string, ReceiptTaskNow>>
  tags?: Readonly<Record<string, ReceiptTagFields | null>>
  /** `empty`: the List holds no Task, so Undo may delete a List the write created. */
  lists?: Readonly<Record<string, { name: string; archived: boolean; empty: boolean } | null>>
}

/** One write of an Undo. `name` is what it puts back, for "Undone, except 'X'" when the write is refused. */
export type ReceiptUndoStep = { name: string } & (
  | { action: 'delete'; taskId: string }
  | { action: 'update'; taskId: string; fields: ReceiptTaskFields }
  | { action: 'uncomplete' | 'complete' | 'unarchive' | 'archive' | 'pauseSeries' | 'resumeSeries'; taskId: string }
  | { action: 'setMyDone'; taskId: string; done: boolean }
  | { action: 'deleteTag'; tagId: string }
  | { action: 'updateTag'; tagId: string; fields: ReceiptTagFields }
  | { action: 'deleteList' | 'archiveList' | 'unarchiveList'; teamId: string }
  | { action: 'renameList'; teamId: string; title: string }
)

/** An Undo's writes, in the order to run them, and the names of what it can't put back. */
export type ReceiptUndoPlan = { steps: ReceiptUndoStep[]; kept: string[] }

const isTaskEffect = (effect: ReceiptEffect): effect is TaskReceiptEffect => 'taskId' in effect
const isTagEffect = (effect: ReceiptEffect): effect is TagReceiptEffect => 'tagId' in effect
const isListEffect = (effect: ReceiptEffect): effect is ListReceiptEffect => 'teamId' in effect

/** The first value each field had before the write and the last it had after: a rename A→B→C is A→C. */
const netChange = <F extends string, V>(changes: { before: Partial<Record<F, V>>; after: Partial<Record<F, V>> }[]) => {
  const before: Partial<Record<F, V>> = {}
  const after: Partial<Record<F, V>> = {}
  for (const change of changes) {
    for (const field of keys(change.after) as F[]) {
      if (!(field in before)) before[field] = change.before[field]
      after[field] = change.after[field]
    }
  }
  return { before, after }
}

/** The fields to put back: changed by the write on net, and still as the write left them. */
const fieldsToRestore = <F extends string, V>(
  net: { before: Partial<Record<F, V>>; after: Partial<Record<F, V>> },
  now: Partial<Record<F, V>>,
): Partial<Record<F, V>> => {
  const fields = filter(
    keys(net.after) as F[],
    (field) =>
      !isEqual(net.before[field] ?? null, net.after[field] ?? null) &&
      isEqual(now[field] ?? null, net.after[field] ?? null),
  )
  return pick(net.before, fields) as Partial<Record<F, V>>
}

type StatusState = 'open' | 'completed' | 'archived'
type StatusKind = 'completed' | 'uncompleted' | 'archived' | 'unarchived'
const STATUS_MOVES: Record<StatusKind, { from: StatusState; to: StatusState }> = {
  completed: { from: 'open', to: 'completed' },
  uncompleted: { from: 'completed', to: 'open' },
  archived: { from: 'open', to: 'archived' },
  unarchived: { from: 'archived', to: 'open' },
}
const statusState = (status: string): StatusState => (status === 'completed' || status === 'archived' ? status : 'open')
/** The write that takes a Task from `now` back to `start`. */
const STATUS_RESTORES: Record<
  StatusState,
  Partial<Record<StatusState, 'uncomplete' | 'complete' | 'unarchive' | 'archive'>>
> = {
  completed: { open: 'uncomplete', archived: 'archive' },
  open: { completed: 'complete', archived: 'archive' },
  archived: { open: 'unarchive', completed: 'unarchive' },
}

/** Steps for one Task the write touched; null `steps` means Undo can't put it back. */
const taskSteps = (effects: TaskReceiptEffect[], now: ReceiptTaskNow): ReceiptUndoStep[] | null => {
  const { taskId } = effects[0]
  const name = effects[effects.length - 1].title
  const created = effects.some((effect) => effect.kind === 'created')
  if (now === null || now.status === 'deleted') return created ? [] : null
  // What the write made goes, whatever happened to it since (archived included).
  if (created) return [{ action: 'delete', taskId, name }]

  const steps: ReceiptUndoStep[] = []
  const updates = filter(effects, (effect): effect is UpdatedEffect => effect.kind === 'updated')
  const fields = fieldsToRestore(netChange(updates), now.fields)
  const update: ReceiptUndoStep | null = size(fields) > 0 ? { action: 'update', taskId, fields, name } : null

  // A status goes back only while the Task still holds the status the write left it in.
  const moves = map(
    filter(effects, (effect) => effect.kind in STATUS_MOVES),
    (effect) => STATUS_MOVES[effect.kind as StatusKind],
  )
  const statusAction =
    size(moves) > 0 && statusState(now.status) === moves[moves.length - 1].to
      ? STATUS_RESTORES[moves[moves.length - 1].to][moves[0].from]
      : undefined
  const status: ReceiptUndoStep | null = statusAction ? { action: statusAction, taskId, name } : null

  // Unarchive first, so the field writes land on a live Task; any other status goes back last.
  if (status?.action === 'unarchive') steps.push(status)
  if (update) steps.push(update)
  if (status && status.action !== 'unarchive') steps.push(status)

  const pauses = filter(effects, (effect) => effect.kind === 'seriesPaused' || effect.kind === 'seriesResumed')
  if (size(pauses) > 0 && pauses[0].kind === pauses[pauses.length - 1].kind) {
    steps.push({ action: pauses[0].kind === 'seriesPaused' ? 'resumeSeries' : 'pauseSeries', taskId, name })
  }

  const myDones = filter(effects, (effect) => effect.kind === 'myDoneToggled')
  if (size(myDones) > 0) {
    const doneBefore = !myDones[0].done
    if (doneBefore !== myDones[myDones.length - 1].done) {
      steps.push({ action: 'setMyDone', taskId, done: doneBefore, name })
    }
  }
  return steps
}

const tagSteps = (effects: TagReceiptEffect[], now: ReceiptTagFields | null): ReceiptUndoStep[] | null => {
  const { tagId } = effects[0]
  const name = effects[effects.length - 1].name
  const created = effects.some((effect) => effect.kind === 'tagCreated')
  if (now === null) return created ? [] : null
  if (created) return [{ action: 'deleteTag', tagId, name }]
  const changes = filter(effects, (effect) => effect.kind === 'tagChanged')
  const fields = fieldsToRestore(netChange(changes), now)
  return size(fields) > 0 ? [{ action: 'updateTag', tagId, fields, name }] : []
}

const listSteps = (
  effects: ListReceiptEffect[],
  now: { name: string; archived: boolean; empty: boolean } | null,
): ReceiptUndoStep[] | null => {
  const { teamId } = effects[0]
  const name = effects[effects.length - 1].name
  const created = effects.some((effect) => effect.kind === 'listCreated')
  if (now === null) return created ? [] : null
  // A List made by the write that holds Tasks since stays: deleting it would take them too.
  if (created) return now.empty ? [{ action: 'deleteList', teamId, name }] : null

  const steps: ReceiptUndoStep[] = []
  const renames = filter(effects, (effect) => effect.kind === 'listRenamed')
  if (size(renames) > 0 && renames[0].before !== now.name && now.name === renames[renames.length - 1].name) {
    steps.push({ action: 'renameList', teamId, title: renames[0].before, name })
  }
  const archives = filter(effects, (effect) => effect.kind === 'listArchived' || effect.kind === 'listUnarchived')
  if (size(archives) > 0) {
    const archivedBefore = archives[0].kind === 'listUnarchived'
    const archivedAfter = archives[archives.length - 1].kind === 'listArchived'
    if (archivedBefore !== archivedAfter && now.archived === archivedAfter) {
      steps.unshift({ action: archivedBefore ? 'archiveList' : 'unarchiveList', teamId, name })
    }
  }
  return steps
}

/**
 * What an Undo writes. Each Task, tag or List the write touched is put back once, from the write's net change:
 * what it created is deleted, a field goes back to its value before the write unless changed again since, and a
 * status or archive goes back only while it still holds what the write left. A Task deleted since is named in
 * `kept`, as is anything else it can't put back. Things touched last are put back first.
 */
export const planReceiptUndo = (effects: readonly ReceiptEffect[], now: ReceiptNow): ReceiptUndoPlan => {
  const entityKey = (effect: ReceiptEffect): string | null => {
    if (isTaskEffect(effect)) return `task:${effect.taskId}`
    if (isTagEffect(effect)) return `tag:${effect.tagId}`
    if (isListEffect(effect)) return `list:${effect.teamId}`
    return null
  }
  const keyed = filter(
    map(effects, (effect, index) => ({ effect, index, key: entityKey(effect) })),
    (row): row is { effect: ReceiptEffect; index: number; key: string } => row.key !== null,
  )
  const groups = groupBy(keyed, 'key')
  const lastIndex = (key: string) => groups[key][groups[key].length - 1].index
  const lastFirst = [...keys(groups)].sort((a, b) => lastIndex(b) - lastIndex(a))
  const steps: ReceiptUndoStep[] = []
  const kept: string[] = []
  for (const key of lastFirst) {
    const group = map(groups[key], 'effect')
    const first = group[0]
    let planned: ReceiptUndoStep[] | null
    let name: string
    if (isTaskEffect(first)) {
      planned = taskSteps(group as TaskReceiptEffect[], now.tasks[first.taskId] ?? null)
      name = (group[group.length - 1] as TaskReceiptEffect).title
    } else if (isTagEffect(first)) {
      planned = tagSteps(group as TagReceiptEffect[], now.tags?.[first.tagId] ?? null)
      name = (group[group.length - 1] as TagReceiptEffect).name
    } else {
      const list = first as ListReceiptEffect
      planned = listSteps(group as ListReceiptEffect[], now.lists?.[list.teamId] ?? null)
      name = (group[group.length - 1] as ListReceiptEffect).name
    }
    if (planned === null) kept.push(name)
    else steps.push(...planned)
  }
  return { steps, kept }
}

/** Whether the Receipt has anything its Undo could put back. */
export const receiptHasUndo = (effects: readonly ReceiptEffect[]): boolean =>
  effects.some((effect) => effect.kind !== 'other')

const quoted = (title: string) => `'${title}'`

const countOrTitle = (verb: string, titles: string[], noun = 'Tasks'): string =>
  size(titles) === 1 ? `${verb} ${quoted(titles[0])}` : `${verb} ${size(titles)} ${noun}`

type UpdateKind = 'renamed' | 'moved' | 'changed'

const updateKind = (effect: UpdatedEffect): UpdateKind => {
  const changed = keys(effect.after)
  if (isEqual(changed, ['title'])) return 'renamed'
  if (isEqual(changed, ['teamId']) && effect.teamName) return 'moved'
  return 'changed'
}

const updatedPart = (kind: UpdateKind, effects: UpdatedEffect[]): string => {
  const titles = map(effects, 'title')
  if (kind === 'renamed' && size(effects) === 1) {
    return `Renamed ${quoted(String(effects[0].before.title ?? ''))} to ${quoted(effects[0].title)}`
  }
  if (kind === 'moved') {
    const lists = uniq(map(effects, 'teamName'))
    const moved = countOrTitle('Moved', titles)
    return size(lists) === 1 ? `${moved} to ${lists[0]}` : moved
  }
  return countOrTitle(kind === 'renamed' ? 'Renamed' : 'Changed', titles)
}

type SimpleKind = Exclude<ReceiptEffect['kind'], 'updated' | 'other' | 'myDoneToggled' | 'listRenamed'>

const VERBS: Record<SimpleKind, { verb: string; noun: string }> = {
  created: { verb: 'Created', noun: 'Tasks' },
  completed: { verb: 'Completed', noun: 'Tasks' },
  uncompleted: { verb: 'Reopened', noun: 'Tasks' },
  archived: { verb: 'Archived', noun: 'Tasks' },
  unarchived: { verb: 'Unarchived', noun: 'Tasks' },
  seriesPaused: { verb: 'Paused', noun: 'repeats' },
  seriesResumed: { verb: 'Resumed', noun: 'repeats' },
  tagCreated: { verb: 'Created the tag', noun: 'tags' },
  tagChanged: { verb: 'Changed the tag', noun: 'tags' },
  listCreated: { verb: 'Created the List', noun: 'Lists' },
  listArchived: { verb: 'Archived the List', noun: 'Lists' },
  listUnarchived: { verb: 'Unarchived the List', noun: 'Lists' },
}

const nameOf = (effect: ReceiptEffect): string =>
  'title' in effect ? effect.title : 'name' in effect ? effect.name : effect.summary

const groupPart = (group: ReceiptEffect[]): string => {
  const first = group[0]
  const names = map(group, nameOf)
  switch (first.kind) {
    case 'other':
      return first.summary
    case 'updated':
      return updatedPart(updateKind(first), group as UpdatedEffect[])
    case 'myDoneToggled':
      return countOrTitle(first.done ? 'Marked done' : 'Marked not done', names)
    case 'listRenamed':
      return size(group) === 1
        ? `Renamed the List ${quoted(first.before)} to ${quoted(first.name)}`
        : `Renamed ${size(group)} Lists`
    default: {
      const { verb, noun } = VERBS[first.kind]
      return size(group) === 1 ? `${verb} ${quoted(names[0])}` : `${verb.split(' ')[0]} ${size(group)} ${noun}`
    }
  }
}

/**
 * A Task's updates as one net change where the first stood: a rename A→B→C reads as A→C, and one that ends where
 * it began drops out.
 */
const netUpdates = (effects: readonly ReceiptEffect[]): ReceiptEffect[] => {
  const updatesByTask = groupBy(
    filter(effects, (effect): effect is UpdatedEffect => effect.kind === 'updated'),
    'taskId',
  )
  return compact(
    map(effects, (effect) => {
      if (effect.kind !== 'updated') return effect
      const updates = updatesByTask[effect.taskId]
      if (updates[0] !== effect) return null
      const net = netChange(updates)
      const changed = filter(
        keys(net.after) as ReceiptTaskField[],
        (field) => !isEqual(net.before[field] ?? null, net.after[field] ?? null),
      )
      if (size(changed) === 0) return null
      const last = updates[updates.length - 1]
      return {
        ...last,
        before: pick(net.before, changed),
        after: pick(net.after, changed),
      }
    }),
  )
}

/** What a Receipt line names: an effect's Task, tag or List, so one touched twice by like writes counts once. */
const subjectKey = (effect: ReceiptEffect, index: number): string =>
  'taskId' in effect
    ? effect.taskId
    : 'tagId' in effect
      ? effect.tagId
      : 'teamId' in effect
        ? effect.teamId
        : `${index}`

/**
 * The Receipt's one line ("Created 'Call mom' · Moved 3 Tasks to Work"): each Task's updates collapsed to its net
 * change, then like writes grouped, each thing counted once, in the order the write first made each kind.
 */
export const receiptSummary = (turnEffects: readonly ReceiptEffect[]): string => {
  // A write whose updates all ended where they began still names them, rather than reading as nothing.
  const net = netUpdates(turnEffects)
  const effects = size(net) > 0 ? net : turnEffects
  const groupKey = (effect: ReceiptEffect, index: number): string => {
    if (effect.kind === 'other') return `other:${index}`
    if (effect.kind === 'updated') return `updated:${updateKind(effect)}:${effect.teamName ?? ''}`
    if (effect.kind === 'myDoneToggled') return `myDone:${effect.done}`
    return effect.kind
  }
  const rows = map(effects, (effect, index) => ({ effect, index, key: groupKey(effect, index) }))
  const groups = groupBy(rows, 'key')
  return join(
    map(uniq(map(rows, 'key')), (key) =>
      groupPart(
        map(
          uniqBy(groups[key], (row) => subjectKey(row.effect, row.index)),
          'effect',
        ),
      ),
    ),
    ' · ',
  )
}

/** How the Receipt reads once undone: "Undone", or "Undone, except 'X'" naming what Undo couldn't put back. */
export const receiptUndoneLine = (kept: readonly string[] = []): string =>
  size(kept) === 0
    ? 'Undone'
    : `Undone, except ${size(kept) <= 2 ? join(map(kept, quoted), ' and ') : `${size(kept)} things`}`

export const RECEIPT_TASK_ROWS = 3

/** The Tasks a Receipt shows as Task rows (at most three, each once) and how many more it touched. */
export const receiptTaskRows = (
  effects: readonly ReceiptEffect[],
): { rows: { taskId: string; title: string }[]; moreCount: number } => {
  const touched: { taskId: string; title: string }[] = []
  for (const effect of filter(effects, isTaskEffect)) {
    const seen = touched.find((row) => row.taskId === effect.taskId)
    if (seen) seen.title = effect.title
    else touched.push({ taskId: effect.taskId, title: effect.title })
  }
  return { rows: take(touched, RECEIPT_TASK_ROWS), moreCount: Math.max(0, size(touched) - RECEIPT_TASK_ROWS) }
}
