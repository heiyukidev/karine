import { SERIES_SLOT_MS_MODE, seriesSlotMs, removeExceptionOccurrence } from '@karine/types/series'
import { assign, forEach, map, some } from 'lodash'
import { normalizeRecurrence } from './series'
import { fromConvexTask, type ConvexTaskDoc } from './taskDoc'

const occupancyTask = (task: ConvexTaskDoc) => fromConvexTask(task)

/** Live Series head has no materialized Slot; mutation ownership still occupies dueTime. */
export const seriesMutationSlot = (task: ConvexTaskDoc): number | undefined =>
  seriesSlotMs(occupancyTask(task), SERIES_SLOT_MS_MODE.ownership)

export const seriesTasksByMaterializedSlot = <T extends ConvexTaskDoc>(seriesTasks: T[]): Map<number, T[]> => {
  const bySlot = new Map<number, T[]>()
  forEach(seriesTasks, (task) => {
    const slot = seriesSlotMs(occupancyTask(task), SERIES_SLOT_MS_MODE.ownership)
    if (typeof slot !== 'number') return
    const atSlot = bySlot.get(slot)
    if (atSlot) {
      atSlot.push(task)
      return
    }
    bySlot.set(slot, [task])
  })
  return bySlot
}

export const slotStillOwnedBySeries = (
  seriesTasks: ConvexTaskDoc[],
  rootTaskId: string,
  slot: number,
  excludeTaskId?: string,
): boolean =>
  some(seriesTasks, (t) => {
    if (excludeTaskId && t._id === excludeTaskId) return false
    if (t._id === rootTaskId) return false
    return seriesSlotMs(occupancyTask(t), SERIES_SLOT_MS_MODE.materialized) === slot
  })

export const seriesTasksAfterClearUnownedSlotException = (
  seriesTasks: ConvexTaskDoc[],
  rootTaskId: string,
  slot: number,
  excludeTaskId?: string,
): ConvexTaskDoc[] => {
  if (slotStillOwnedBySeries(seriesTasks, rootTaskId, slot, excludeTaskId)) return seriesTasks
  return map(seriesTasks, (seriesTask) => {
    const recurrence = normalizeRecurrence(seriesTask.recurrence)
    if (!recurrence) return seriesTask
    const prior = recurrence.exceptionOccurrences ?? []
    const exceptionOccurrences = removeExceptionOccurrence(prior, slot)
    if (exceptionOccurrences.length === prior.length) return seriesTask
    return assign({}, seriesTask, { recurrence: assign({}, recurrence, { exceptionOccurrences }) })
  })
}
