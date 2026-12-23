import type { Task } from '@karine/types'
import { occurrenceWriteArgs } from '@karine/types/series'
import { compact, find, get, uniq } from 'lodash'

/** Resolve deep-linked task (or virtual id) to the id of its row in a flat task list. */
export function findRootTaskIdForFocus(tasks: readonly Task[], focusedRaw: string | undefined): string | undefined {
  if (!focusedRaw) return undefined
  const baseTaskId = get(occurrenceWriteArgs(focusedRaw), 'baseTaskId')
  const needles = uniq(compact([focusedRaw, baseTaskId]))
  const hit = find(tasks, (task) => needles.includes(task.id))
  return hit?.id
}
