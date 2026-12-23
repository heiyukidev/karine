import { computed, ref, type MaybeRef } from 'vue'
import { useNow } from '@vueuse/core'
import { reject } from 'lodash'
import { getUserTimezone } from '@karine/datetime'
import { pickNextUp } from '@karine/task-logic/next-up'
import { TaskStatus } from '@karine/types'
import { useMe } from '@/hooks/me.hooks'
import { useMarkTaskAsCompleted, useTasks } from '@/hooks/task.hooks'
import { useTeams } from '@/hooks/team.hooks'

const NEXT_UP_CLOCK_MS = 60_000

/** Every List filter off, so a filter left in the URL by a task view never narrows Home. */
const NEXT_UP_LIST_PARAMS = {
  status: TaskStatus.active,
  priorities: undefined,
  tagIds: undefined,
  noTags: undefined,
  title: undefined,
  skipDueDateFilter: true,
}

/**
 * Home **Next up** (ADR 0014): the open-Task planning list this Org already
 * serves, ranked by `pickNextUp`. Done hides the Task at once so the line
 * advances before the subscription catches up.
 */
export function useNextUp(orgId: MaybeRef<string | undefined>) {
  const me = useMe()
  const { teams } = useTeams()
  const { tasks, isLoadingTasks } = useTasks(
    orgId,
    undefined,
    computed(() => NEXT_UP_LIST_PARAMS),
  )
  const { mutateAsync: markAsCompleted } = useMarkTaskAsCompleted(orgId)
  const now = useNow({ interval: NEXT_UP_CLOCK_MS })
  const completingIds = ref<ReadonlySet<string>>(new Set())

  const nextUp = computed(() =>
    pickNextUp({
      tasks: reject(tasks.value, (task) => completingIds.value.has(task._id)),
      lists: teams.value,
      userId: me.value?._id,
      nowMs: now.value.getTime(),
      timezone: getUserTimezone(),
    }),
  )

  const complete = async (taskId: string) => {
    completingIds.value = new Set([...completingIds.value, taskId])
    try {
      await markAsCompleted(taskId)
    } catch {
      const next = new Set(completingIds.value)
      next.delete(taskId)
      completingIds.value = next
    }
  }

  /** True until the user and the open Tasks have loaded; Home holds the Next up line's space meanwhile. */
  const isLoading = computed(() => !me.value || isLoadingTasks.value)

  /** Whether the User has any open Task in this Org, Next up or not. */
  const hasOpenTasks = computed(() => tasks.value.length > 0)

  return { nextUp, isLoading, complete, hasOpenTasks }
}
