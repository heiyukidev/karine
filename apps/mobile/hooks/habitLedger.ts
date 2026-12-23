import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, type ReactMutation } from 'convex/react'
import type { FunctionArgs, FunctionReturnType } from 'convex/server'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import { habitLedgerNextRolloverMs, orderHabitLedgerRows, type HabitLedgerVerb } from '@karine/task-logic/habits-chrome'
import { useConvexSocketDown } from '@/hooks/useConvexSocketDown'
import { useHeldAnswer, useQueryAsOfMs } from '@/hooks/queryClock'
import { createHabitLedgerWriter, scheduleHabitLedgerRollover } from '@/logic/habitLedger'
import { presentAlert } from '@/logic/rnPresent'

export type HabitLedgerRow = FunctionReturnType<typeof api.habitLedger.ledger>[number]
export type HabitHistoryPeriod = FunctionReturnType<typeof api.habitLedger.history>[number]
export type HabitLedgerCreateArgs = Omit<FunctionArgs<typeof api.habitLedger.create>, 'orgId'>

const CREATE_KEY = 'create'

export const useHabitLedger = (orgId: string | undefined) => {
  // The query clock moves the ledger on, and past a period end that falls between its ticks, the rollover does.
  const clockMs = useQueryAsOfMs()
  const [rolledToMs, setRolledToMs] = useState(0)
  const asOfMs = Math.max(clockMs, rolledToMs)
  const data = useHeldAnswer(
    orgId ?? '',
    useQuery(api.habitLedger.ledger, orgId ? { orgId: orgId as Id<'orgs'>, asOfMs } : 'skip'),
  )
  const socketDown = useConvexSocketDown()
  const rolloverMs = habitLedgerNextRolloverMs(data ?? [])
  const habits = useMemo(() => orderHabitLedgerRows(data ?? []), [data])

  useEffect(
    () =>
      rolloverMs === undefined
        ? undefined
        : scheduleHabitLedgerRollover(rolloverMs, { now: Date.now, roll: setRolledToMs }),
    [rolloverMs],
  )

  return {
    habits,
    isLoading: orgId !== undefined && data === undefined && !socketDown,
    asOfMs,
  }
}

export const useHabitHistory = (habitId: Id<'habits'>, asOfMs: number) => ({
  periods: useHeldAnswer(habitId, useQuery(api.habitLedger.history, { habitId, asOfMs })) ?? [],
})

export const useHabitLedgerWrites = (orgId: string | undefined) => {
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(() => new Set())
  const write = useMemo(() => createHabitLedgerWriter({ onPendingChange: setPendingKeys, presentAlert }), [])

  const create = useMutation(api.habitLedger.create)
  const done = useMutation(api.habitLedger.done)
  const undo = useMutation(api.habitLedger.undo)
  const addToPeriod = useMutation(api.habitLedger.addToPeriod)
  const lifecycleMutations: Record<HabitLedgerVerb, ReactMutation<typeof api.habitLedger.end>> = {
    end: useMutation(api.habitLedger.end),
    resume: useMutation(api.habitLedger.resume),
    archive: useMutation(api.habitLedger.archive),
    restore: useMutation(api.habitLedger.restore),
  }

  return {
    createHabit: (args: HabitLedgerCreateArgs) =>
      write(CREATE_KEY, () => create({ ...args, orgId: (orgId ?? '') as Id<'orgs'> })),
    done: (habitId: Id<'habits'>) => write(habitId, () => done({ habitId })),
    undo: (habitId: Id<'habits'>, checkId?: Id<'habitChecks'>) => write(habitId, () => undo({ habitId, checkId })),
    addToPeriod: (habitId: Id<'habits'>, periodStartMs: number) =>
      write(habitId, () => addToPeriod({ habitId, periodStartMs })),
    lifecycle: (verb: HabitLedgerVerb, habitId: Id<'habits'>) =>
      write(habitId, () => lifecycleMutations[verb]({ habitId })),
    isCreating: pendingKeys.has(CREATE_KEY),
    isPendingFor: (habitId: string) => pendingKeys.has(habitId),
  }
}
