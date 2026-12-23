import { useMemo } from 'react'
import { useGlobalSearchParams } from 'expo-router'
import type { Task } from '@karine/types'
import { occurrenceWriteArgs } from '@karine/types/series'
import { find, get, map, some } from 'lodash'

import type { Bucket } from '@karine/task-logic/pipeline'
import { useListDateContext } from '@/hooks/useListDateContext'
import TasksList from './TasksList'
import { Text } from '../ui/text'

type Props = {
  buckets: readonly Bucket[]
  childrenMap: Map<string, Task[]>
  emptyMessage?: string
}

function buildIdTaskMap(buckets: readonly Bucket[]): Map<string, Task> {
  const m = new Map<string, Task>()
  for (const b of buckets) {
    for (const t of b.tasks) {
      m.set(t.id, t)
    }
  }
  return m
}

function focusedTaskIdFromRaw(idMap: Map<string, Task>, focusedRaw: string): string | undefined {
  const baseTaskId = get(occurrenceWriteArgs(focusedRaw), 'baseTaskId')
  const hit = idMap.get(focusedRaw) ?? idMap.get(baseTaskId)
  return hit?.id
}

function bucketKeyContainingTask(buckets: readonly Bucket[], taskId: string): string | undefined {
  const hit = find(buckets, (b) => some(b.tasks, (t) => t.id === taskId))
  return hit?.key
}

export default function BucketedTaskView({ buckets, childrenMap, emptyMessage = 'No tasks found' }: Props) {
  const { taskId: focusedRaw } = useGlobalSearchParams<{ taskId?: string }>()
  const dateContext = useListDateContext()

  const raw = focusedRaw
  const focusStr = Array.isArray(raw) ? raw[0] : raw

  const openBucketKeyForFocus = useMemo(() => {
    if (!focusStr || typeof focusStr !== 'string') return undefined
    const idMap = buildIdTaskMap(buckets)
    const taskId = focusedTaskIdFromRaw(idMap, focusStr)
    if (!taskId) return undefined
    const key = bucketKeyContainingTask(buckets, taskId)
    if (!key) return undefined
    const b = find(buckets, (x) => x.key === key)
    if (b?.openDefault) return undefined
    return key
  }, [buckets, focusStr])

  if (buckets.length === 0) {
    return <Text className="text-secondary text-base mt-8">{emptyMessage}</Text>
  }

  const lastIndex = buckets.length - 1

  return (
    <>
      {map(buckets, (bucket, index) => (
        <TasksList
          key={bucket.key}
          label={bucket.label}
          taskCount={bucket.tasks.length}
          tasks={bucket.tasks}
          childrenMap={childrenMap}
          dateContext={dateContext}
          openDefault={bucket.openDefault}
          forceExpanded={bucket.key === openBucketKeyForFocus}
          isLast={index === lastIndex}
        />
      ))}
    </>
  )
}
