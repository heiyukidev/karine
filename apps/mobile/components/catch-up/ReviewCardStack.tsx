import { colors } from '@/lib/design-tokens'
import React, { useEffect, useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { difference, join, map, split } from 'lodash'
import {
  Archive,
  CalendarArrowUp,
  CalendarCheck,
  CalendarDays,
  CalendarPlus,
  Check,
  Hand,
  SkipForward,
  type LucideIcon,
} from 'lucide-react-native'
import { getPriorityTextClass } from '@karine/task-logic/pipeline'
import { getUserTimezone } from '@karine/datetime'
import { REVIEW_DECISION, type ReviewDecision } from '@karine/types/catch-up'
import TagComponent from '@/components/tags/TagComponent'
import type { CatchUpTask, ReviewCardKind } from '@/hooks/catchUp'
import { useReviewSession } from '@/hooks/useReviewSession'
import { buildCatchUpDueStatusLabels, type CatchUpStackVariant } from '@karine/task-logic/catch-up-chrome'
import { CatchUpStackActionButton } from '@/components/catch-up/CatchUpStackActionButton'
import { InlinePickDate, localDay, tomorrowDate } from '@/components/catch-up/InlinePickDate'
import { reviewCardActions } from '@/logic/review'
import {
  catchUpCardSurfaceStyle,
  catchUpDueTodayTextStyle,
  catchUpMutedTextStyle,
  catchUpOverdueTextStyle,
  catchUpTitleTextStyle,
} from '@/components/catch-up/styles'

export type { CatchUpStackVariant }

interface Props {
  tasks: CatchUpTask[]
  variant: CatchUpStackVariant
  kind: ReviewCardKind
  viewerUserId: string | undefined
  onExhausted: () => void
  orgId?: string
  /** Cards decided (hidden) in this stack, for "Let Karine finish". */
  onDecidedChange?: (decidedIds: string[]) => void
}

const REVIEW_ACTION_ICONS: Partial<Record<ReviewDecision, LucideIcon>> = {
  [REVIEW_DECISION.today]: CalendarCheck,
  [REVIEW_DECISION.tomorrow]: CalendarArrowUp,
  [REVIEW_DECISION.pickDate]: CalendarDays,
  [REVIEW_DECISION.keep]: Hand,
  [REVIEW_DECISION.delay]: CalendarPlus,
  [REVIEW_DECISION.done]: Check,
  [REVIEW_DECISION.archive]: Archive,
  [REVIEW_DECISION.skip]: SkipForward,
}

export default function ReviewCardStack({
  tasks,
  variant,
  kind,
  viewerUserId,
  onExhausted,
  orgId,
  onDecidedChange,
}: Props) {
  const session = useReviewSession({ tasks, orgId, kind, onExhausted })
  const { current, total, index, inlineError, actionsDisabled, orgUnavailable, runDecision } = session
  const decidedKey = join(
    difference(
      map(tasks, (task) => String(task._id)),
      map(session.visible, (task) => String(task._id)),
    ),
    '\n',
  )
  useEffect(() => {
    onDecidedChange?.(decidedKey === '' ? [] : split(decidedKey, '\n'))
  }, [decidedKey, onDecidedChange])
  const [picking, setPicking] = useState<Date | null>(null)
  const currentId = current ? String(current._id) : undefined
  useEffect(() => {
    setPicking(null)
  }, [currentId])

  const dueStatus = useMemo(
    () =>
      buildCatchUpDueStatusLabels(
        current
          ? {
              dueTime: current.dueTime,
              variant,
              index,
              total,
              nowMs: Date.now(),
              timezone: getUserTimezone(),
            }
          : null,
      ),
    [current, index, total, variant],
  )

  const actions = useMemo(
    () => (current ? reviewCardActions(kind, current, viewerUserId) : []),
    [current, kind, viewerUserId],
  )

  if (!current || total === 0) {
    return null
  }

  const commitPick = (date: Date) => {
    setPicking(null)
    void runDecision(REVIEW_DECISION.pickDate, { date: localDay(date) })
  }

  const priorityTextClass = getPriorityTextClass(current.priority)

  return (
    <View className="mb-8">
      <Text className="text-base font-semibold mb-2" style={catchUpTitleTextStyle}>
        {dueStatus.sectionTitle}
      </Text>
      <Text className="text-sm mb-3" style={catchUpMutedTextStyle}>
        {dueStatus.progressLabel}
      </Text>
      <View key={String(current._id)} style={catchUpCardSurfaceStyle}>
        <Text className="text-base mb-1" style={catchUpTitleTextStyle} numberOfLines={1}>
          {current.title}
        </Text>
        <Text className="text-sm mb-2" style={catchUpMutedTextStyle}>
          {current.teamName}
        </Text>
        <Text
          className="text-sm mb-3"
          style={variant === 'dueToday' ? catchUpDueTodayTextStyle : catchUpOverdueTextStyle}
        >
          {dueStatus.statusLabel}
        </Text>
        <Text className={`text-sm mb-2 ${priorityTextClass}`}>{String(current.priority)}</Text>
        <View className="flex-row flex-wrap">
          {map(current.tagIds ?? [], (tagId) => (
            <TagComponent key={tagId} tagId={tagId} />
          ))}
        </View>
      </View>
      <View className="flex-row flex-wrap justify-between gap-2 mt-4">
        {map(actions, (action) => {
          const Icon = REVIEW_ACTION_ICONS[action.decision] ?? Check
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
                void runDecision(action.decision)
              }}
            />
          )
        })}
      </View>
      {picking ? (
        <InlinePickDate
          value={picking}
          confirmLabel="Move"
          confirmAccessibilityLabel={`Move to ${localDay(picking)}`}
          onChange={setPicking}
          onCancel={() => setPicking(null)}
          onConfirm={commitPick}
        />
      ) : null}
      {orgUnavailable ? (
        <Text className="text-sm text-warning mt-2">Organization unavailable. Pull to refresh, then try again.</Text>
      ) : null}
      {inlineError ? <Text className="text-sm text-danger mt-2">{inlineError}</Text> : null}
    </View>
  )
}
