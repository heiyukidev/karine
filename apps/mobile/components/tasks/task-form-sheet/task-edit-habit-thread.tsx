import React, { useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { usePathname, useGlobalSearchParams } from 'expo-router'
import { isEmpty, map } from 'lodash'
import { getUserTimezone } from '@karine/datetime'
import { habitsToLink, habitThreadEntries } from '@karine/task-logic/habits-chrome'
import { HabitThreadLog } from '@/components/habits/HabitThreadLog'
import { useHabitLinkWrites, useTaskHabitThread } from '@/hooks/habitLinks'
import { resolveOrgIdFromRoute } from '@/logic/routeParams'

export function TaskEditHabitThread({ taskId }: { taskId: string }) {
  const pathname = usePathname()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId?: string }>()
  const orgId = resolveOrgIdFromRoute(rawOrgId, pathname)
  const { links, checks, habits } = useTaskHabitThread(taskId, orgId)
  const writes = useHabitLinkWrites()
  const [picking, setPicking] = useState(false)

  const entries = useMemo(
    () =>
      habitThreadEntries({
        host: 'task',
        timezone: getUserTimezone(),
        links: map(links, (row) => ({
          _id: row._id,
          linkedAt: row.linkedAt,
          counting: row.counting,
          title: row.habitTitle,
        })),
        checks: map(checks, (row) => ({ ...row, source: { kind: 'taskComplete' }, title: row.habitTitle })),
      }),
    [links, checks],
  )
  const linkable = useMemo(() => habitsToLink(habits, map(links, 'habitId')), [habits, links])

  // Someone with no Habits and no thread has nothing to read or do here.
  if (isEmpty(entries) && isEmpty(linkable)) return null

  const pick = async (habitId: string) => {
    setPicking(false)
    await writes.link(taskId, habitId)
  }

  return (
    <View className="py-2" accessibilityLabel="Habits">
      <Text className="text-sm font-semibold text-secondary" accessibilityRole="header">
        Habits
      </Text>
      {isEmpty(entries) ? null : (
        <View className="mt-1">
          <HabitThreadLog
            entries={entries}
            disabled={writes.isPending}
            actions={{
              onSetCounting: (linkId, counting) => void writes.setCounting(linkId, counting),
              onUnlink: (linkId) => void writes.unlink(linkId),
              onUndo: (habitId, checkId) => void writes.undoCheck(habitId, checkId),
            }}
          />
        </View>
      )}
      {isEmpty(linkable) ? null : (
        <View className="mt-1">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: picking, disabled: writes.isPending }}
            disabled={writes.isPending}
            onPress={() => setPicking((open) => !open)}
            className={`min-h-11 justify-center self-start px-2 active:opacity-70 ${writes.isPending ? 'opacity-50' : ''}`}
          >
            <Text className="text-sm text-accent-text">+ Link a habit</Text>
          </Pressable>
          {picking ? (
            <View className="flex-row flex-wrap gap-2">
              {map(linkable, (habit) => (
                <Pressable
                  key={habit._id}
                  accessibilityRole="button"
                  accessibilityLabel={`Link ${habit.title}`}
                  disabled={writes.isPending}
                  onPress={() => void pick(habit._id)}
                  className="min-h-11 justify-center rounded-lg border border-line bg-card px-3 active:opacity-70"
                >
                  <Text className="text-sm text-primary">{habit.title}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      )}
    </View>
  )
}
