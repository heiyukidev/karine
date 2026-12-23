import { colors } from '@/lib/design-tokens'
import React, { useEffect, useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { map } from 'lodash'
import {
  Archive,
  CalendarDays,
  CalendarX,
  Check,
  FolderOpen,
  Hand,
  Library,
  Minus,
  Play,
  Plus,
  SkipForward,
  Square,
  TrendingDown,
  type LucideIcon,
} from 'lucide-react-native'
import type { WeeklyReviewSectionProgress } from '@karine/task-logic/weekly-review'
import {
  MISSED_HABIT_TARGET_DECISION,
  PAUSED_SERIES_DECISION,
  REVIEW_DECISION,
  STALE_LIST_DECISION,
  type WeeklyReviewDecision,
} from '@karine/types/catch-up'
import { isMissedHabitTargetCard, type WeeklyReviewCard } from '@/hooks/catchUp'
import type { WeeklyReviewSessionState } from '@/hooks/useWeeklyReviewSession'
import { CatchUpStackActionButton } from '@/components/catch-up/CatchUpStackActionButton'
import { InlinePickDate, localDay, tomorrowDate } from '@/components/catch-up/InlinePickDate'
import { missedHabitTargetLabel } from '@karine/task-logic/habits-chrome'
import { weeklyReviewCardHeading } from '@karine/task-logic/review-card'
import { weeklyReviewCardActions } from '@/logic/review'
import { catchUpCardSurfaceStyle, catchUpMutedTextStyle, catchUpTitleTextStyle } from '@/components/catch-up/styles'

interface Props {
  session: WeeklyReviewSessionState
  viewerUserId: string | undefined
  orgId?: string
}

const WEEKLY_ACTION_ICONS: Partial<Record<WeeklyReviewDecision, LucideIcon>> = {
  [REVIEW_DECISION.pickDate]: CalendarDays,
  [REVIEW_DECISION.clearDate]: CalendarX,
  [REVIEW_DECISION.keep]: Hand,
  [REVIEW_DECISION.done]: Check,
  [REVIEW_DECISION.archive]: Archive,
  [PAUSED_SERIES_DECISION.resume]: Play,
  [STALE_LIST_DECISION.open]: FolderOpen,
  [STALE_LIST_DECISION.markCollection]: Library,
  [MISSED_HABIT_TARGET_DECISION.lowerTarget]: TrendingDown,
  [MISSED_HABIT_TARGET_DECISION.end]: Square,
}

const sectionStatus = (entry: WeeklyReviewSectionProgress<WeeklyReviewCard>): string => {
  if (entry.skipped) return 'skipped'
  if (entry.total === 0) return 'none'
  return entry.complete ? 'done' : `${entry.doneCount}/${entry.total}`
}

const TargetStepButton = ({
  Icon,
  disabled,
  onPress,
  accessibilityLabel,
}: {
  Icon: LucideIcon
  disabled: boolean
  onPress: () => void
  accessibilityLabel: string
}) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    className={`min-h-11 min-w-11 items-center justify-center rounded-md border border-line ${disabled ? 'opacity-40' : ''}`}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled }}
  >
    <Icon size={18} color={disabled ? colors.textTertiary : colors.text} />
  </Pressable>
)

/** The Weekly review stack: one section at a time, each skippable, with section progress. */
export default function WeeklyReviewStack({ session, viewerUserId, orgId }: Props) {
  const { view, actionsDisabled, inlineError, runDecision, skipSection } = session
  const current = view.current
  const card = view.currentCard
  const [picking, setPicking] = useState<Date | null>(null)
  const [loweredTarget, setLoweredTarget] = useState<number | null>(null)
  const cardId = card ? String(card._id) : undefined
  useEffect(() => {
    setPicking(null)
    setLoweredTarget(null)
  }, [cardId])

  const actions = useMemo(
    () => (current && card ? weeklyReviewCardActions(current.section, card, viewerUserId) : []),
    [card, current, viewerUserId],
  )

  if (!current || !card) return null
  const heading = weeklyReviewCardHeading(current.section, card, Date.now())
  const habit = isMissedHabitTargetCard(card) ? card : undefined

  const commitPick = (date: Date) => {
    setPicking(null)
    void runDecision(REVIEW_DECISION.pickDate, { date: localDay(date) })
  }

  return (
    <View className="mb-8">
      <View className="flex-row flex-wrap gap-2 mb-4" accessibilityLabel="Sections">
        {map(view.sections, (entry) => {
          const isCurrent = entry.section === current.section
          return (
            <View
              key={entry.section}
              className={`rounded-full border px-3 py-1 ${isCurrent ? 'border-accent' : 'border-line'}`}
            >
              <Text className={`text-xs ${isCurrent ? 'text-primary font-semibold' : 'text-secondary'}`}>
                {entry.label} · {sectionStatus(entry)}
              </Text>
            </View>
          )
        })}
      </View>
      <Text className="text-base font-semibold mb-2" style={catchUpTitleTextStyle}>
        {current.label}
      </Text>
      <Text className="text-sm mb-3" style={catchUpMutedTextStyle}>
        {view.progressLabel}
      </Text>
      <View key={cardId} style={catchUpCardSurfaceStyle}>
        <Text className="text-base mb-1" style={catchUpTitleTextStyle} numberOfLines={2}>
          {heading.title}
        </Text>
        {habit ? (
          <Text className="text-sm" style={catchUpMutedTextStyle}>
            {missedHabitTargetLabel(habit, Date.now())}
          </Text>
        ) : null}
        {!habit && heading.detail ? (
          <Text className="text-sm" style={catchUpMutedTextStyle}>
            {heading.detail}
          </Text>
        ) : null}
      </View>
      <View className="flex-row flex-wrap justify-between gap-2 mt-4">
        {map(actions, (action) => {
          const Icon = WEEKLY_ACTION_ICONS[action.decision] ?? Check
          return (
            <CatchUpStackActionButton
              key={action.decision}
              label={action.label}
              disabled={actionsDisabled}
              icon={<Icon size={22} color={colors.text} />}
              onPress={() => {
                if (action.decision === REVIEW_DECISION.pickDate) {
                  setPicking(tomorrowDate())
                  return
                }
                if (action.decision === MISSED_HABIT_TARGET_DECISION.lowerTarget && habit) {
                  setLoweredTarget(habit.target - 1)
                  return
                }
                void runDecision(action.decision)
              }}
            />
          )
        })}
      </View>
      {inlineError ? <Text className="text-sm text-danger mt-2">{inlineError}</Text> : null}
      {picking ? (
        <InlinePickDate
          value={picking}
          confirmLabel="Set start"
          confirmAccessibilityLabel={`Start on ${localDay(picking)}`}
          onChange={setPicking}
          onCancel={() => setPicking(null)}
          onConfirm={commitPick}
        />
      ) : null}
      {habit && loweredTarget !== null ? (
        <View className="mt-3 flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-2">
            <TargetStepButton
              Icon={Minus}
              disabled={loweredTarget <= 1}
              onPress={() => setLoweredTarget(Math.max(1, loweredTarget - 1))}
              accessibilityLabel="Lower the new target"
            />
            <Text className="text-base font-semibold text-primary tabular-nums" accessibilityLabel="New target">
              {loweredTarget}
            </Text>
            <TargetStepButton
              Icon={Plus}
              disabled={loweredTarget >= habit.target - 1}
              onPress={() => setLoweredTarget(Math.min(habit.target - 1, loweredTarget + 1))}
              accessibilityLabel="Raise the new target"
            />
          </View>
          <View className="flex-row gap-4">
            <Pressable
              onPress={() => setLoweredTarget(null)}
              className="min-h-11 justify-center px-2"
              accessibilityRole="button"
              accessibilityLabel="Cancel lower target"
            >
              <Text className="text-base text-secondary">Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                const target = loweredTarget
                setLoweredTarget(null)
                void runDecision(MISSED_HABIT_TARGET_DECISION.lowerTarget, { target })
              }}
              disabled={actionsDisabled}
              className="min-h-11 justify-center px-2"
              accessibilityRole="button"
              accessibilityLabel={`Set target to ${loweredTarget}`}
            >
              <Text className="text-base font-semibold text-accent-text">Set target</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      <Pressable
        onPress={skipSection}
        disabled={actionsDisabled}
        className="mt-4 min-h-11 flex-row items-center justify-center gap-2"
        accessibilityRole="button"
        accessibilityLabel={`Skip ${current.label}`}
        accessibilityState={{ disabled: actionsDisabled }}
      >
        <SkipForward size={18} color={colors.textSecondary} />
        <Text className="text-base text-secondary">Skip {current.label}</Text>
      </Pressable>
      {!orgId ? (
        <Text className="text-sm text-warning mt-2">Organization unavailable. Pull to refresh, then try again.</Text>
      ) : null}
    </View>
  )
}
