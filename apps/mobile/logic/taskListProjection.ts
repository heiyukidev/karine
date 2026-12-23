import type { TaskLaneView } from '@karine/device-copy'
import { processTaskPipeline, type PipelineResult } from '@karine/task-logic/pipeline'

import type { TaskListSurface } from './taskListSurface'

/** `not-loaded`: no Device copy and no socket. `boot`: no Device copy yet, the socket is up. */
export type ProjectionStatus = 'ready' | 'not-loaded' | 'boot'

export type TaskListProjection = PipelineResult & {
  status: ProjectionStatus
  /** `live` once the lane's live load resolved; `device` while the list shows only the Device copy. */
  origin: 'device' | 'live'
}

/** A Task-list screen's buckets, from the lane's Device copy rows. */
export const projectTaskList = (args: {
  view: TaskLaneView
  surface: TaskListSurface
  socketDown: boolean
  nowMs: number
  timezone: string
  liveResolved: boolean
}): TaskListProjection => {
  const piped = processTaskPipeline(args.view.tasks, args.surface.pipelineConfig, {
    nowMs: args.nowMs,
    timezone: args.timezone,
  })
  return {
    buckets: piped.buckets,
    rootTasks: piped.rootTasks,
    childrenMap: piped.childrenMap,
    isEmpty: piped.isEmpty,
    status: args.view.status === 'ready' ? 'ready' : args.socketDown ? 'not-loaded' : 'boot',
    origin: args.liveResolved ? 'live' : 'device',
  }
}
