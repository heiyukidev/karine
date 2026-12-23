import { assign, get } from 'lodash'
import { occurrenceRef } from '@karine/types/series'
import { fromConvexTaskClient, type ConvexClientTask } from './fromConvexTask'

export type OpenedTaskProjectionRow = {
  _id: string
  dueTime?: number | null
  endTime?: number | null
  originalOccurrenceDueTime?: number
}

export type OpenedTaskProjection<T extends OpenedTaskProjectionRow> = {
  formRow: T
  seriesHead: T
}

export const projectOpenedTask = <T extends OpenedTaskProjectionRow>(
  rawTask: T,
  openedTaskId: string | undefined,
): OpenedTaskProjection<T> => {
  const identity = occurrenceRef(openedTaskId)
  if (get(identity, 'kind') !== 'virtual' || !get(identity, 'slot')) {
    return { formRow: rawTask, seriesHead: rawTask }
  }

  const occurrenceDueTime = get(identity, 'slot') as number
  const baseDue = get(rawTask, 'dueTime')
  const baseEnd = get(rawTask, 'endTime')
  const duration = baseDue != null && baseEnd != null ? baseEnd - baseDue : undefined

  return {
    formRow: assign({}, rawTask, {
      _id: openedTaskId,
      dueTime: occurrenceDueTime,
      endTime: duration != null ? occurrenceDueTime + duration : baseEnd,
      originalOccurrenceDueTime: occurrenceDueTime,
    }) as T,
    seriesHead: rawTask,
  }
}

export type OpenedLoadedTask = ConvexClientTask & {
  _id: string
}

const withOpenedIdentity = (row: OpenedLoadedTask): OpenedLoadedTask => assign({}, row, { id: get(row, '_id') })

export const loadOpenedTask = (
  rawRow: unknown,
  openedTaskId: string | undefined,
): OpenedTaskProjection<OpenedLoadedTask> => {
  const mapped = fromConvexTaskClient(rawRow)
  const row = assign({}, mapped, { _id: mapped.id }) as OpenedLoadedTask
  const { formRow, seriesHead } = projectOpenedTask(row, openedTaskId)
  if (formRow === seriesHead) {
    const loaded = withOpenedIdentity(formRow)
    return { formRow: loaded, seriesHead: loaded }
  }
  return {
    formRow: withOpenedIdentity(formRow),
    seriesHead: withOpenedIdentity(seriesHead),
  }
}
