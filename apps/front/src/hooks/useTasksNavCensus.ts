import { computed, type ComputedRef, type Ref } from 'vue'
import { filter, map } from 'lodash'
import { TaskStatus } from '@karine/types'
import { buildTasksNavCensus, type TasksNavCensus } from '@karine/task-logic/tasks-frame'
import { api } from '@convex/api'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'
import { useLocalDay } from '@/hooks/useLocalDay'
import { useQueryAsOfMs } from '@/hooks/useQueryAsOfMs'
import { taskFromConvexRow } from '@/logic/fromConvexRow'

const EMPTY_CENSUS: TasksNavCensus = {
  todayOccurrenceCount: 0,
  next7OccurrenceCount: 0,
  activeBaseCountByTeamId: {},
  activeBaseCountByTagId: {},
}

export function useTasksNavCensus(orgId: Readonly<Ref<string | undefined>>): ComputedRef<TasksNavCensus> {
  const localDay = useLocalDay()
  const asOfMs = useQueryAsOfMs()
  const { data } = useReactiveConvexQuery(
    api.tasks.listForCurrentUser,
    computed(() => ({
      orgId: orgId.value,
      status: TaskStatus.active,
      skipDueDateFilter: true as const,
      asOfMs: asOfMs.value,
    })),
    {
      enabled: computed(() => Boolean(orgId.value)),
    },
  )

  return computed(() => {
    if (!orgId.value) return EMPTY_CENSUS
    const tasks = filter(
      map(data.value ?? [], (row) => taskFromConvexRow(row)),
      (task) => task.status === TaskStatus.active,
    )
    // Reading the local day recounts Today when the day turns over, not only when the Tasks change.
    return buildTasksNavCensus({
      tasks,
      nowMs: Date.now(),
      timezone: localDay.value.timezone,
    })
  })
}
