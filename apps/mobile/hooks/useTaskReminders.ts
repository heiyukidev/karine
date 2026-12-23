import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import { getUserTimezone } from '@karine/datetime'
import {
  editTaskReminderRow,
  newTaskReminderDraft,
  planTaskReminderSection,
  planTaskReminderWrite,
  taskReminderDraftAt,
  type TaskReminderEdit,
  type TaskReminderNotify,
  type TaskReminderRowState,
  type TaskReminderSchedule,
} from '@karine/task-logic/reminder-chrome'
import { occurrenceWriteArgs } from '@karine/types/series'
import { showToast } from '@/components/ui/toast'
import { createReminderRows, type ReminderRowKind } from '@/logic/reminderRows'
import { newPhoneCreateId } from '@/logic/phoneCreateId'

const BANNER_DISMISSED_KEY = 'karine.reminderCutoverBanner.dismissed'
// Rung follows the clock, so a one-shot strikes through while the Task is open.
const NOW_TICK_MS = 30_000

const taskRowKind = (
  timezone: string,
): ReminderRowKind<TaskReminderRowState, TaskReminderEdit, TaskReminderSchedule, TaskReminderNotify> => ({
  plan: (row) => {
    const write = planTaskReminderWrite(row, timezone)
    if (write.kind === 'hold') return write
    return write.kind === 'create'
      ? { kind: 'create', payload: write.schedule }
      : { kind: 'update', reminderId: write.reminderId, payload: write.schedule }
  },
  edit: editTaskReminderRow,
  draft: (key) => newTaskReminderDraft(key, Date.now(), timezone),
  notifyDraft: (key, action) => taskReminderDraftAt(key, action.at, timezone),
})

export function useTaskReminders(input: { taskId: string; dueTimeMs: number | null; isComplete: boolean }) {
  const baseTaskId = useMemo(() => occurrenceWriteArgs(input.taskId).baseTaskId, [input.taskId])
  const saved = useQuery(api.reminders.listForTask, baseTaskId ? { taskId: baseTaskId } : 'skip')
  const createMutation = useMutation(api.reminders.createForTask)
  const updateMutation = useMutation(api.reminders.updateForTask)
  const removeMutation = useMutation(api.reminders.remove)

  const [local, setLocal] = useState<TaskReminderRowState[]>([])
  const [bannerDismissed, setBannerDismissed] = useState(true)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), NOW_TICK_MS)
    return () => clearInterval(tick)
  }, [])

  useEffect(() => {
    AsyncStorage.getItem(BANNER_DISMISSED_KEY)
      .then((value) => setBannerDismissed(value === '1'))
      .catch(() => setBannerDismissed(false))
  }, [])

  const mutations = useRef({ createMutation, updateMutation, removeMutation, baseTaskId })
  mutations.current = { createMutation, updateMutation, removeMutation, baseTaskId }

  const rows = useMemo(
    () =>
      createReminderRows(
        {
          create: (schedule) =>
            mutations.current.createMutation({
              taskId: mutations.current.baseTaskId,
              ...schedule,
              timezone: getUserTimezone(),
            }),
          update: async (reminderId, schedule) => {
            await mutations.current.updateMutation({
              reminderId: reminderId as Id<'reminders'>,
              ...schedule,
              timezone: getUserTimezone(),
            })
          },
          remove: async (reminderId) => {
            await mutations.current.removeMutation({ reminderId: reminderId as Id<'reminders'> })
          },
          failed: (text) => showToast(`Reminder not saved. ${text}`),
          newKey: newPhoneCreateId,
          onLocalChange: setLocal,
        },
        taskRowKind(getUserTimezone()),
      ),
    [],
  )

  const plan = useMemo(
    () =>
      planTaskReminderSection({
        saved: saved ?? [],
        local,
        isComplete: input.isComplete,
        dueTimeMs: input.dueTimeMs,
        timezone: getUserTimezone(),
        nowMs,
        bannerDismissed,
      }),
    [bannerDismissed, input.dueTimeMs, input.isComplete, local, nowMs, saved],
  )

  const dismissBanner = () => {
    setBannerDismissed(true)
    AsyncStorage.setItem(BANNER_DISMISSED_KEY, '1').catch(() => undefined)
  }

  return { plan, rows, dismissBanner }
}
