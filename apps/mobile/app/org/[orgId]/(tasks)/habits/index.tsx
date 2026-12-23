import { colors } from '@/lib/design-tokens'
import React, { useState } from 'react'
import { ActivityIndicator, Keyboard, Pressable, ScrollView, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useGlobalSearchParams, useRouter } from 'expo-router'
import { castArray, head, isEmpty, map } from 'lodash'
import { getUserTimezone } from '@karine/datetime'
import { HABIT_PERIOD_CHOICES } from '@karine/task-logic/habits-chrome'
import type { Id } from '@convex/dataModel'
import { useHabitLedger, useHabitLedgerWrites } from '@/hooks/habitLedger'
import { HabitLedgerRow } from '@/components/habits/HabitLedgerRow'
import { StackBackButton } from '@/components/navigation/StackBackButton'
import {
  stackBodyScrollStyle,
  stackScreenRootStyle,
  stackScrollContentStyle,
} from '@/components/navigation/stackChrome'
import { Input } from '@/components/ui/input'
import { cn } from '~/lib/utils'

const WEEKLY = 'FREQ=WEEKLY;INTERVAL=1'

export default function HabitLedgerScreen() {
  const router = useRouter()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string | string[] }>()
  const orgId = head(castArray(rawOrgId)) || undefined
  const { habits, isLoading, asOfMs } = useHabitLedger(orgId)
  const writes = useHabitLedgerWrites(orgId)
  const [openHabitId, setOpenHabitId] = useState<Id<'habits'> | null>(null)

  const [draftTitle, setDraftTitle] = useState('')
  const [draftTarget, setDraftTarget] = useState('1')
  const [draftRrule, setDraftRrule] = useState(WEEKLY)

  const submitCreate = async () => {
    Keyboard.dismiss()
    const created = await writes.createHabit({
      title: draftTitle,
      rrule: draftRrule,
      target: Number(draftTarget),
      timezone: getUserTimezone(),
    })
    if (created) setDraftTitle('')
  }

  return (
    <View style={stackScreenRootStyle}>
      <SafeAreaView style={stackScreenRootStyle} className="flex-1 bg-app">
        <View className="flex-row items-center justify-between px-3 py-2 border-b border-line min-h-[52px]">
          <StackBackButton onPress={() => router.back()} />
          <Text className="text-base font-semibold" style={{ color: colors.text }}>
            Habits
          </Text>
          <View className="min-w-11" />
        </View>

        <ScrollView
          style={stackBodyScrollStyle}
          contentContainerStyle={stackScrollContentStyle}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View className="gap-3 mb-6">
            <View className="flex-row gap-3">
              <View className="flex-1">
                <Text className="text-sm text-secondary mb-1">Habit</Text>
                <Input
                  value={draftTitle}
                  onChangeText={setDraftTitle}
                  placeholder="Gym"
                  placeholderTextColor={colors.textTertiary}
                  accessibilityLabel="Habit"
                  returnKeyType="done"
                  onSubmitEditing={() => void submitCreate()}
                />
              </View>
              <View className="w-24">
                <Text className="text-sm text-secondary mb-1">Target</Text>
                <Input
                  value={draftTarget}
                  onChangeText={setDraftTarget}
                  keyboardType="number-pad"
                  accessibilityLabel="Target"
                  style={{ fontVariant: ['tabular-nums'] }}
                />
              </View>
            </View>
            <View>
              <Text className="text-sm text-secondary mb-1">Per</Text>
              <View className="flex-row gap-2" accessibilityRole="radiogroup">
                {map(HABIT_PERIOD_CHOICES, (choice) => {
                  const selected = choice.rrule === draftRrule
                  return (
                    <Pressable
                      key={choice.rrule}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      onPress={() => setDraftRrule(choice.rrule)}
                      className={cn(
                        'flex-1 min-h-11 items-center justify-center rounded-lg',
                        selected ? 'bg-accent' : 'bg-card',
                      )}
                    >
                      <Text className={cn('text-base', selected ? 'text-on-accent font-medium' : 'text-primary')}>
                        {choice.label}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={writes.isCreating}
              onPress={() => void submitCreate()}
              className={cn(
                'min-h-11 items-center justify-center rounded-lg bg-accent active:bg-accent-hover',
                writes.isCreating && 'opacity-50',
              )}
            >
              <Text className="text-base font-medium text-on-accent">Add habit</Text>
            </Pressable>
          </View>

          {isLoading ? (
            <ActivityIndicator color={colors.accent} />
          ) : isEmpty(habits) ? (
            <Text className="text-base text-secondary">No habits yet.</Text>
          ) : (
            <View className="border-t border-line">
              {map(habits, (habit) => (
                <HabitLedgerRow
                  key={habit._id}
                  habit={habit}
                  asOfMs={asOfMs}
                  writes={writes}
                  isOpen={openHabitId === habit._id}
                  onToggle={() => setOpenHabitId(openHabitId === habit._id ? null : habit._id)}
                />
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  )
}
