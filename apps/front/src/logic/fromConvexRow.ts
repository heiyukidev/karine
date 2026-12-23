import { assign, get, pick } from 'lodash'
import { parseTagStatus } from '@karine/types'
import { fromConvexTaskClient } from '@karine/task-logic/convex-adapter'
import { loadOpenedTask } from '@karine/task-logic/edit'
import { parseRecurrenceFrequency, type Recurrence, type TaskView } from '@/types/Task'
import type { Tag } from '@/types/Tag'

const recurrenceFromConvex = (raw: unknown, domainRecurrence: Recurrence | undefined): Recurrence | undefined => {
  if (!domainRecurrence) return undefined
  const frequency = parseRecurrenceFrequency(get(raw, 'frequency'))
  if (frequency === undefined) return domainRecurrence
  return assign({}, domainRecurrence, { frequency })
}

export function taskFromConvexRow(row: unknown): TaskView {
  const domain = fromConvexTaskClient(row)
  const id = domain.id
  const creationTime = get(row, '_creationTime') as number | undefined
  const updatedAt = (get(row, 'updatedAt') ?? domain.createdAt ?? creationTime) as number | undefined

  return {
    ...domain,
    _id: id,
    recurrence: recurrenceFromConvex(get(row, 'recurrence'), domain.recurrence),
    tracking: domain.tracking,
    updatedAt,
    isPublic: get(row, 'isPublic') as boolean | undefined,
    publicToken: get(row, 'publicToken') as string | undefined,
  }
}

const leftoverTaskViewChrome = (raw: unknown) =>
  pick(taskFromConvexRow(raw), ['isPublic', 'publicToken', 'recurrence', 'updatedAt'])

const wrapOpenedRow = (row: { id: string }, leftover: ReturnType<typeof leftoverTaskViewChrome>): TaskView =>
  assign({}, row, leftover, { _id: get(row, 'id') }) as TaskView

export function wrapOpenedTaskLoad(raw: unknown, openedId: string | undefined) {
  const loaded = loadOpenedTask(raw, openedId)
  const leftover = leftoverTaskViewChrome(raw)
  return {
    formRow: wrapOpenedRow(get(loaded, 'formRow'), leftover),
    seriesHead: wrapOpenedRow(get(loaded, 'seriesHead'), leftover),
  }
}

export function tagFromConvexRow(row: unknown): Tag {
  const id = String(get(row, '_id') ?? get(row, 'id') ?? '')
  const createdAt = (get(row, '_creationTime') ?? get(row, 'createdAt')) as number | undefined

  return {
    id,
    _id: id,
    createdAt,
    title: String(get(row, 'title') ?? ''),
    color: String(get(row, 'color') ?? ''),
    status: parseTagStatus(get(row, 'status')),
    ownerId: String(get(row, 'ownerId') ?? ''),
    teamId: String(get(row, 'teamId') ?? ''),
  }
}
