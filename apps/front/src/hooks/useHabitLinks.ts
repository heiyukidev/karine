import { computed, ref, toValue, type MaybeRefOrGetter } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { notify } from '@/lib/toast'
import { HABIT_LEDGER_ALERT_TITLE, habitLedgerErrorMessage } from '@karine/task-logic/habits-chrome'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'
import { useQueryAsOfMs } from '@/hooks/useQueryAsOfMs'

/** The Task side of the thread: its links and the checks its Complete wrote. Empty for anyone but the Task owner. */
export const useTaskHabitThread = (taskId: MaybeRefOrGetter<string | undefined>, orgId: MaybeRefOrGetter<string>) => {
  const args = computed(() => ({ taskId: toValue(taskId) ?? '' }))
  const enabled = computed(() => args.value.taskId !== '')
  const { data: links } = useReactiveConvexQuery(api.habitLinks.linksForTask, args, { enabled })
  const { data: checks } = useReactiveConvexQuery(api.habitLinks.checksForTask, args, { enabled })
  const asOfMs = useQueryAsOfMs()
  const { data: habits } = useReactiveConvexQuery(
    api.habitLedger.ledger,
    computed(() => ({ orgId: toValue(orgId) as Id<'orgs'>, asOfMs: asOfMs.value })),
    { enabled },
  )
  return {
    links: computed(() => links.value ?? []),
    checks: computed(() => checks.value ?? []),
    habits: computed(() => habits.value ?? []),
  }
}

export const useHabitLinksForHabit = (habitId: MaybeRefOrGetter<string | null>) => {
  const { data } = useReactiveConvexQuery(
    api.habitLinks.linksForHabit,
    computed(() => ({ habitId: (toValue(habitId) ?? '') as Id<'habits'> })),
    { enabled: computed(() => toValue(habitId) !== null) },
  )
  return { links: computed(() => data.value ?? []) }
}

export const useHabitLinkWrites = () => {
  const pending = ref(false)
  const { mutate: linkMutation } = useConvexMutation(api.habitLinks.link)
  const { mutate: countingMutation } = useConvexMutation(api.habitLinks.setCounting)
  const { mutate: unlinkMutation } = useConvexMutation(api.habitLinks.unlink)
  const { mutate: undoMutation } = useConvexMutation(api.habitLedger.undo)

  const guarded =
    <Args>(mutate: (args: Args) => Promise<unknown>) =>
    async (args: Args) => {
      if (pending.value) return
      pending.value = true
      try {
        await mutate(args)
      } catch (error) {
        notify({ title: HABIT_LEDGER_ALERT_TITLE, text: habitLedgerErrorMessage(error), type: 'error' })
      } finally {
        pending.value = false
      }
    }

  return {
    link: guarded((args: { taskId: string; habitId: string }) =>
      linkMutation({ taskId: args.taskId, habitId: args.habitId as Id<'habits'> }),
    ),
    setCounting: guarded((args: { linkId: string; counting: boolean }) =>
      countingMutation({ linkId: args.linkId as Id<'habitLinks'>, counting: args.counting }),
    ),
    unlink: guarded((args: { linkId: string }) => unlinkMutation({ linkId: args.linkId as Id<'habitLinks'> })),
    undoCheck: guarded((args: { habitId: string; checkId: string }) =>
      undoMutation({ habitId: args.habitId as Id<'habits'>, checkId: args.checkId as Id<'habitChecks'> }),
    ),
    isPending: pending,
  }
}
