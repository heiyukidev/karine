import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { lowerFirst } from 'lodash'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import { getUserTimezone } from '@karine/datetime'
import type { HabitPhase } from '@karine/task-logic/habit'
import { habitPeriodTitle } from '@karine/task-logic/habits-chrome'
import { planHabitReminderSection, type ReminderRowState } from '@karine/task-logic/reminder-chrome'
import { showToast } from '@/components/ui/toast'
import { createReminderRows } from '@/logic/reminderRows'
import { newPhoneCreateId } from '@/logic/phoneCreateId'

export type HabitRemindersHabit = {
  _id: Id<'habits'>
  rrule: string
  timezone: string
  phase: HabitPhase
  count: number
  target: number
  periodStartMs: number
}

export function useHabitReminders(habit: HabitRemindersHabit) {
  const saved = useQuery(api.reminders.listForHabit, { habitId: habit._id })
  const createMutation = useMutation(api.reminders.createForHabit)
  const updateMutation = useMutation(api.reminders.update)
  const removeMutation = useMutation(api.reminders.remove)

  const [local, setLocal] = useState<ReminderRowState[]>([])

  const mutations = useRef({ createMutation, updateMutation, removeMutation, habitId: habit._id })
  mutations.current = { createMutation, updateMutation, removeMutation, habitId: habit._id }

  const rows = useMemo(
    () =>
      createReminderRows({
        create: (cadence) =>
          mutations.current.createMutation({
            habitId: mutations.current.habitId,
            ...cadence,
            timezone: getUserTimezone(),
          }),
        update: async (reminderId, cadence) => {
          await mutations.current.updateMutation({
            reminderId: reminderId as Id<'reminders'>,
            ...cadence,
            timezone: getUserTimezone(),
          })
        },
        remove: async (reminderId) => {
          await mutations.current.removeMutation({ reminderId: reminderId as Id<'reminders'> })
        },
        failed: (text) => showToast(`Reminder not saved. ${text}`),
        newKey: newPhoneCreateId,
        onLocalChange: setLocal,
      }),
    [],
  )

  const plan = useMemo(
    () =>
      planHabitReminderSection({
        saved: saved ?? [],
        local,
        phase: habit.phase,
        count: habit.count,
        target: habit.target,
        period: lowerFirst(
          habitPeriodTitle({
            rrule: habit.rrule,
            timezone: habit.timezone,
            startMs: habit.periodStartMs,
            currentStartMs: habit.periodStartMs,
          }),
        ),
      }),
    [habit.count, habit.periodStartMs, habit.phase, habit.rrule, habit.target, habit.timezone, local, saved],
  )

  return { plan, rows }
}
