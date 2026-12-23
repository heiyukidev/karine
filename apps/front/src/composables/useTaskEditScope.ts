import { computed, type ComputedRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'

/** Where the Task edit runs: the route. The Task comes from the URL and closing goes back to the list. */
export type TaskEditScope = {
  taskId: ComputedRef<string>
  /**
   * A write answered with another Task (a repeat's occurrence turned into its own Task, or a field save on an opened
   * occurrence that wrote its Series, front ADR-0007): the edit follows it.
   */
  followTask: (taskId: string) => Promise<void> | void
}

/** Whether the edit follows the Task a write answered with: any Task other than the one already open. */
export const followsWrite = (openedTaskId: string, answeredTaskId: string | undefined): boolean =>
  !!answeredTaskId && answeredTaskId !== openedTaskId

/** The Task edit's host: the route. */
export const useTaskEditScope = (): TaskEditScope => {
  const route = useRoute()
  const router = useRouter()
  return {
    taskId: computed(() => (route.params.taskId as string | undefined) ?? ''),
    followTask: async (taskId) => {
      await router.replace({ name: route.name!, params: { ...route.params, taskId }, query: route.query })
    },
  }
}
