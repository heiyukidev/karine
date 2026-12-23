import { computed, onScopeDispose, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { notify } from '@/lib/toast'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import type { FunctionArgs, FunctionReference } from 'convex/server'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'
import { useQueryAsOfMs } from '@/hooks/useQueryAsOfMs'
import {
  HABIT_LEDGER_ALERT_TITLE,
  habitLedgerErrorMessage,
  habitLedgerNextRolloverMs,
  orderHabitLedgerRows,
} from '@karine/task-logic/habits-chrome'

const MAX_TIMER_MS = 2 ** 31 - 1

export const useHabitLedger = (orgId: MaybeRefOrGetter<string>) => {
  // The query clock moves the ledger on, and past a period end that falls between its ticks, the rollover does.
  const clockMs = useQueryAsOfMs()
  const rolledToMs = ref(0)
  const asOfMs = computed(() => Math.max(clockMs.value, rolledToMs.value))
  const { data, isPending } = useReactiveConvexQuery(
    api.habitLedger.ledger,
    computed(() => ({ orgId: toValue(orgId) as Id<'orgs'>, asOfMs: asOfMs.value })),
  )
  const habits = computed(() => orderHabitLedgerRows(data.value ?? []))

  let timer: ReturnType<typeof setTimeout> | undefined
  const rollAt = (atMs: number) => {
    const waitMs = atMs - Date.now()
    if (waitMs <= 0) {
      rolledToMs.value = atMs
      return
    }
    timer = setTimeout(() => rollAt(atMs), Math.min(waitMs, MAX_TIMER_MS))
  }
  watch(
    () => habitLedgerNextRolloverMs(habits.value),
    (atMs) => {
      clearTimeout(timer)
      if (atMs !== undefined) rollAt(atMs)
    },
    { immediate: true },
  )
  onScopeDispose(() => clearTimeout(timer))

  return { habits, isLoading: computed(() => isPending.value && data.value === undefined), asOfMs }
}

export const useHabitHistory = (habitId: MaybeRefOrGetter<string | null>, asOfMs: MaybeRefOrGetter<number>) => {
  const { data } = useReactiveConvexQuery(
    api.habitLedger.history,
    computed(() => ({ habitId: (toValue(habitId) ?? '') as Id<'habits'>, asOfMs: toValue(asOfMs) })),
    { enabled: computed(() => toValue(habitId) !== null) },
  )
  // The previous Habit's periods linger until the new subscription answers.
  const answeredFor = ref<string | null>(null)
  watch(data, () => {
    answeredFor.value = toValue(habitId)
  })
  return {
    periods: computed(() => (answeredFor.value === toValue(habitId) ? (data.value ?? []) : [])),
  }
}

export const useHabitLedgerWrites = () => {
  const pendingHabitIds = ref(new Set<string>())

  const guarded =
    <Args extends { habitId: Id<'habits'> }>(mutate: (args: Args) => Promise<unknown>) =>
    async (args: Args): Promise<boolean> => {
      if (pendingHabitIds.value.has(args.habitId)) return false
      pendingHabitIds.value.add(args.habitId)
      try {
        await mutate(args)
        return true
      } catch (error) {
        notify({ title: HABIT_LEDGER_ALERT_TITLE, text: habitLedgerErrorMessage(error), type: 'error' })
        return false
      } finally {
        pendingHabitIds.value.delete(args.habitId)
      }
    }

  const { mutate: create } = useConvexMutation(api.habitLedger.create)
  const isCreating = ref(false)
  const createHabit = async (args: Parameters<typeof create>[0]): Promise<boolean> => {
    if (isCreating.value) return false
    isCreating.value = true
    try {
      await create(args)
      return true
    } catch (error) {
      notify({ title: HABIT_LEDGER_ALERT_TITLE, text: habitLedgerErrorMessage(error), type: 'error' })
      return false
    } finally {
      isCreating.value = false
    }
  }

  const mutation = <Mutation extends FunctionReference<'mutation'>>(reference: Mutation) => {
    const { mutate } = useConvexMutation(reference)
    return guarded((args: FunctionArgs<Mutation>) => mutate(args))
  }

  return {
    createHabit,
    isCreating,
    editHabit: mutation(api.habitLedger.edit),
    done: mutation(api.habitLedger.done),
    undo: mutation(api.habitLedger.undo),
    addToPeriod: mutation(api.habitLedger.addToPeriod),
    lifecycle: {
      end: mutation(api.habitLedger.end),
      resume: mutation(api.habitLedger.resume),
      archive: mutation(api.habitLedger.archive),
      restore: mutation(api.habitLedger.restore),
    },
    isPendingFor: (habitId: string) => pendingHabitIds.value.has(habitId),
  }
}
