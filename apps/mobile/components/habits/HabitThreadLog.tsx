import React from 'react'
import { Pressable, Text, View } from 'react-native'
import { map } from 'lodash'
import type { HabitThreadEntry } from '@karine/task-logic/habits-chrome'

export type HabitThreadLogActions = {
  onSetCounting: (linkId: string, counting: boolean) => void
  onUnlink: (linkId: string) => void
  onUndo: (habitId: string, checkId: string) => void
}

const isLive = (entry: HabitThreadEntry) => (entry.kind === 'link' ? entry.counting : entry.counts)

function ThreadButton({
  label,
  hint,
  tone,
  disabled,
  onPress,
}: {
  label: string
  hint: string
  tone: string
  disabled: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={label}
      accessibilityHint={hint}
      disabled={disabled}
      onPress={onPress}
      className={`min-h-11 justify-center px-2 active:opacity-70 ${disabled ? 'opacity-50' : ''}`}
    >
      <Text className={`text-sm font-medium ${tone}`}>{label}</Text>
    </Pressable>
  )
}

/** The Habit link thread: each link with Count and Unlink, each check with Undo while it counts. */
export function HabitThreadLog({
  entries,
  disabled,
  actions,
}: {
  entries: HabitThreadEntry[]
  disabled: boolean
  actions: HabitThreadLogActions
}) {
  return (
    <View className="border-l border-line pl-4">
      {map(entries, (entry) => {
        const live = isLive(entry)
        return (
          <View key={`${entry.kind}:${entry.id}`} className="flex-row items-center justify-between gap-3 py-2">
            <View
              className={`h-2 w-2 rounded-full ${live ? 'bg-accent' : 'bg-line'}`}
              style={{ position: 'absolute', left: -20, top: 16 }}
            />
            <View className="flex-1" accessible accessibilityLabel={`${entry.what}, ${entry.when}, ${entry.standing}`}>
              <Text className={`text-base ${live ? 'text-primary' : 'text-tertiary'}`}>{entry.what}</Text>
              <Text className="text-sm text-secondary" style={{ fontVariant: ['tabular-nums'] }}>
                {entry.when} · {entry.standing}
              </Text>
            </View>
            {entry.kind === 'link' ? (
              <View className="flex-row">
                <ThreadButton
                  label={entry.counting ? 'Stop counting' : 'Count'}
                  hint={entry.what}
                  tone="text-accent-text"
                  disabled={disabled}
                  onPress={() => actions.onSetCounting(entry.id, !entry.counting)}
                />
                <ThreadButton
                  label="Unlink"
                  hint={entry.what}
                  tone="text-danger"
                  disabled={disabled}
                  onPress={() => actions.onUnlink(entry.id)}
                />
              </View>
            ) : entry.counts ? (
              <ThreadButton
                label="Undo"
                hint={entry.what}
                tone="text-primary"
                disabled={disabled}
                onPress={() => actions.onUndo(entry.habitId, entry.id)}
              />
            ) : null}
          </View>
        )
      })}
    </View>
  )
}
