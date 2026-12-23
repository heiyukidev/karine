import { getUserTimezone } from '@karine/datetime'
import type { TaskLane } from '@karine/device-copy'
import { useMemo } from 'react'
import { useDeviceCopyWatch, useOrgDeviceCopy } from '@/hooks/deviceCopy'
import { useLaneLoad } from '@/hooks/liveLoad'
import { projectTaskList, type TaskListProjection } from '@/logic/taskListProjection'
import type { TaskListSurface } from '@/logic/taskListSurface'
import { useConvexSocketDown } from '@/hooks/useConvexSocketDown'
import { useLocalDayStart } from '@/hooks/useLocalDayStart'

/**
 * Team-list and Shared Inbox read path. The Device copy is the source of truth; `useLaneLoad`
 * keeps the lane current from Convex. Shared Inbox rows live in their own lane that
 * listForCurrentUser hydrates do not treat as covered.
 */
export function useTaskListProjection(surface: TaskListSurface): TaskListProjection {
  const copy = useOrgDeviceCopy()
  const socketDown = useConvexSocketDown()
  const laneKey = JSON.stringify({ dataSource: surface.dataSource, query: surface.query })
  const lane = useMemo(() => JSON.parse(laneKey) as TaskLane, [laneKey])
  const view = useDeviceCopyWatch(copy, { type: 'tasks', lane })
  const { liveResolved } = useLaneLoad(lane)
  // Re-projects when the local day turns over, so Today moves to the new day without waiting for a data change.
  useLocalDayStart()

  return projectTaskList({
    view,
    surface,
    socketDown,
    nowMs: Date.now(),
    timezone: getUserTimezone(),
    liveResolved,
  })
}
