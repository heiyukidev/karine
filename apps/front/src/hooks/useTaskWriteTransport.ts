import type { MaybeRef } from 'vue'
import { get, omit } from 'lodash'
import { createTaskWriteTransport } from '@karine/task-logic/writes'
import { useCreateTask, useUpdateTask } from '@/hooks/task.hooks'

/** Online Convex writes for web. Held / Create-id commit stays closed in `@karine/task-logic/writes`. */
export function useTaskWriteTransport(orgId: MaybeRef<string | undefined>) {
  const createTask = useCreateTask(orgId)
  const updateTask = useUpdateTask(orgId)
  return createTaskWriteTransport({
    kind: 'onlineConvex',
    create: (input) => createTask(input),
    update: async (args) => {
      const taskId = get(args, 'taskId')
      const updated = await updateTask(
        typeof taskId === 'string' ? taskId : '',
        omit(args, ['taskId']) as Parameters<typeof updateTask>[1],
      )
      if (!updated) return null
      return { title: updated.title, tagIds: updated.tagIds }
    },
  })
}
