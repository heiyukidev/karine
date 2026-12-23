import React, { useMemo } from 'react'
import { Pressable, Text, View } from 'react-native'
import { compact, get, isEmpty, join, lowerFirst, map } from 'lodash'
import {
  HABIT_LEDGER_PHASE_LABELS,
  HABIT_LEDGER_VERB_LABELS,
  habitLedgerCanCheck,
  habitLedgerLine,
  habitLedgerPastTarget,
  habitLedgerVerbs,
  habitPeriodTitle,
  habitThreadPeriods,
} from '@karine/task-logic/habits-chrome'
import type { Id } from '@convex/dataModel'
import { HabitReminders } from '@/components/habits/HabitReminders'
import { HabitThreadLog } from '@/components/habits/HabitThreadLog'
import { useHabitLinksForHabit, useHabitLinkWrites } from '@/hooks/habitLinks'
import { useHabitHistory, type HabitLedgerRow as LedgerRow, type useHabitLedgerWrites } from '@/hooks/habitLedger'

type Writes = ReturnType<typeof useHabitLedgerWrites>

const statusLine = (habit: LedgerRow) =>
  join(compact([get(HABIT_LEDGER_PHASE_LABELS, habit.phase), habitLedgerPastTarget(habit) ? 'Past target' : '']), ' · ')

const periodTitle = (habit: LedgerRow, startMs: number) =>
  habitPeriodTitle({ rrule: habit.rrule, timezone: habit.timezone, startMs, currentStartMs: habit.periodStartMs })

function LedgerButton({
  label,
  onPress,
  disabled,
  tone = 'text-primary',
  accessibilityLabel,
}: {
  label: string
  onPress: () => void
  disabled: boolean
  tone?: string
  accessibilityLabel?: string
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={onPress}
      className={`min-h-11 justify-center px-3 active:opacity-70 ${disabled ? 'opacity-50' : ''}`}
    >
      <Text className={`text-base font-medium ${tone}`}>{label}</Text>
    </Pressable>
  )
}

function HabitLedgerHistory({ habit, asOfMs, writes }: { habit: LedgerRow; asOfMs: number; writes: Writes }) {
  const { periods } = useHabitHistory(habit._id, asOfMs)
  const { links } = useHabitLinksForHabit(habit._id)
  const linkWrites = useHabitLinkWrites()
  const pending = writes.isPendingFor(habit._id)
  const canCheck = habitLedgerCanCheck(habit.phase)
  const threadPeriods = useMemo(
    () =>
      habitThreadPeriods({
        timezone: habit.timezone,
        periods: map(periods, (period) => ({
          ...period,
          checks: map(period.checks, (check) => ({ ...check, habitId: habit._id, title: check.taskTitle })),
        })),
        links: map(links, (row) => ({
          _id: row._id,
          linkedAt: row.linkedAt,
          counting: row.counting,
          title: row.taskTitle,
        })),
      }),
    [habit._id, habit.timezone, links, periods],
  )

  return (
    <View className="mt-4 gap-4">
      {map(threadPeriods, (period) => {
        const title = periodTitle(habit, period.startMs)
        return (
          <View key={period.startMs}>
            <View className="flex-row items-baseline justify-between gap-3">
              <Text className="text-base font-medium text-primary">{title}</Text>
              <Text className="text-sm text-secondary" style={{ fontVariant: ['tabular-nums'] }}>
                {period.count}/{habit.target}
              </Text>
            </View>
            {isEmpty(period.entries) ? (
              <Text className="text-sm text-secondary mt-1">No checks</Text>
            ) : (
              <View className="mt-1">
                <HabitThreadLog
                  entries={period.entries}
                  disabled={pending || linkWrites.isPending}
                  actions={{
                    onSetCounting: (linkId, counting) => void linkWrites.setCounting(linkId, counting),
                    onUnlink: (linkId) => void linkWrites.unlink(linkId),
                    onUndo: (habitId, checkId) =>
                      void writes.undo(habitId as Id<'habits'>, checkId as Id<'habitChecks'>),
                  }}
                />
              </View>
            )}
            {canCheck ? (
              <Pressable
                accessibilityRole="button"
                disabled={pending}
                onPress={() => void writes.addToPeriod(habit._id, period.startMs)}
                className={`min-h-11 justify-center active:opacity-70 ${pending ? 'opacity-50' : ''}`}
              >
                <Text className="text-sm text-secondary">Add a check to {lowerFirst(title)}</Text>
              </Pressable>
            ) : null}
          </View>
        )
      })}
      <HabitReminders habit={habit} />
      <View className="flex-row gap-2">
        {map(habitLedgerVerbs(habit.phase), (verb) => (
          <LedgerButton
            key={verb}
            label={get(HABIT_LEDGER_VERB_LABELS, verb)}
            disabled={pending}
            onPress={() => void writes.lifecycle(verb, habit._id)}
          />
        ))}
      </View>
    </View>
  )
}

export function HabitLedgerRow({
  habit,
  isOpen,
  onToggle,
  asOfMs,
  writes,
}: {
  habit: LedgerRow
  isOpen: boolean
  onToggle: () => void
  asOfMs: number
  writes: Writes
}) {
  const pending = writes.isPendingFor(habit._id)
  const status = statusLine(habit)

  return (
    <View className="border-b border-line py-4">
      <View className="flex-row items-start justify-between gap-4">
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: isOpen }}
          onPress={onToggle}
          className="flex-1 min-h-11 active:opacity-70"
        >
          <Text className="text-xl font-semibold text-primary">{habit.title}</Text>
          {status ? <Text className="text-sm text-secondary mt-1">{status}</Text> : null}
        </Pressable>
        <View className="items-end">
          <Text className="text-3xl font-semibold text-primary" style={{ fontVariant: ['tabular-nums'] }}>
            {habitLedgerLine(habit)}
          </Text>
          <View className="mt-2 flex-row justify-end gap-2">
            {habitLedgerCanCheck(habit.phase) ? (
              <LedgerButton
                label="Done"
                tone="text-success"
                disabled={pending}
                onPress={() => void writes.done(habit._id)}
              />
            ) : null}
            {habit.count > 0 ? (
              <LedgerButton label="Undo" disabled={pending} onPress={() => void writes.undo(habit._id)} />
            ) : null}
          </View>
        </View>
      </View>
      {isOpen ? <HabitLedgerHistory habit={habit} asOfMs={asOfMs} writes={writes} /> : null}
    </View>
  )
}
