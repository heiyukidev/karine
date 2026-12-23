import { colors } from '@/lib/design-tokens'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, Pressable, ActivityIndicator } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { castArray, filter, forEach, head, isEmpty, map } from 'lodash'
import { useGlobalSearchParams, useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import { Settings } from 'lucide-react-native'
import { BottomSheetModal, BottomSheetModalProvider } from '@gorhom/bottom-sheet'
import { REVIEW_KIND, type ReviewKind } from '@karine/types/catch-up'
import { weeklyReviewShouldFinish } from '@karine/task-logic/weekly-review'
import { getUserTimezone } from '@karine/datetime'
import {
  useCompleteReview,
  useReviewCards,
  useReviewSeason,
  useWeeklyReviewCards,
  type ReviewCardKind,
} from '@/hooks/catchUp'
import { useWeeklyReviewSession } from '@/hooks/useWeeklyReviewSession'
import { useMe } from '@/hooks/auth'
import { useActiveTeams } from '@/hooks/team'
import { useSetTaskFormSheetDefaults } from '@/components/tasks/task-form-sheet'
import ReviewCardStack, { type CatchUpStackVariant } from '@/components/catch-up/ReviewCardStack'
import WeeklyReviewStack from '@/components/catch-up/WeeklyReviewStack'
import { RevealScrollView } from '@/components/catch-up/RevealScrollView'
import ReviewEmptyState from '@/components/catch-up/EmptyState'
import CatchUpSettings from '@/components/catch-up/CatchUpSettings'
import { catchUpScreenBodyStyle, catchUpTitleTextStyle } from '@/components/catch-up/styles'
import { StackBackButton } from '@/components/navigation/StackBackButton'
import {
  stackBodyScrollStyle,
  stackScreenRootStyle,
  stackScrollContentStyle,
} from '@/components/navigation/stackChrome'
import {
  REVIEW_DAY_KINDS,
  REVIEW_KIND_LABELS,
  initialReviewTab,
  parseReviewKindParam,
  reviewCardsLeft,
  reviewCompletionsOnLeave,
  reviewEmptyMessage,
  reviewScreenTabs,
} from '@/logic/review'

type ReviewCards = ReturnType<typeof useReviewCards>

/** Cards left in a kind: a stack the user emptied in this Review counts as zero before the server catches up. */
const remainingCards = (cards: ReviewCards, exhausted: ReadonlySet<CatchUpStackVariant> | undefined): number =>
  (exhausted?.has('overdue') ? 0 : cards.overdueCount) + (exhausted?.has('dueToday') ? 0 : cards.dueTodayCount)

export default function ReviewScreen() {
  const router = useRouter()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string }>()
  const { kind: rawKind } = useLocalSearchParams<{ kind?: string }>()
  const orgId = head(castArray(rawOrgId))
  const settingsRef = useRef<BottomSheetModal>(null)
  const [activeKind, setActiveKind] = useState<ReviewKind>(() => initialReviewTab(parseReviewKindParam(rawKind)))
  const cardsByKind: Record<ReviewCardKind, ReviewCards> = {
    startTheDay: useReviewCards(orgId, 'startTheDay'),
    closeOut: useReviewCards(orgId, 'closeOut'),
  }
  const weekly = useWeeklyReviewCards(orgId)
  const weeklySession = useWeeklyReviewSession({ sections: weekly.sections, orgId })
  const me = useMe()
  const { teams } = useActiveTeams()
  const completeReview = useCompleteReview()

  useSetTaskFormSheetDefaults({})

  // Leaving records a Review completion for each kind opened here that is in season, or that
  // the user emptied here (ADR-0032).
  const season = useReviewSeason()
  const openedKindsRef = useRef<Set<ReviewKind>>(new Set([activeKind]))
  const exhaustedRef = useRef<Partial<Record<ReviewKind, Set<CatchUpStackVariant>>>>({})
  const leaveState = {
    cardsByKind,
    completeReview,
    season,
    weeklyRemaining: weeklySession.remainingCount,
    weeklyEmptied: weeklyReviewShouldFinish(weeklySession.view),
  }
  const leaveStateRef = useRef(leaveState)
  leaveStateRef.current = leaveState

  useEffect(() => {
    openedKindsRef.current.add(activeKind)
  }, [activeKind])

  // `beforeRemove` is the leave (back button, swipe back), not a re-render or a push on top.
  const navigation = useNavigation()
  useEffect(
    () =>
      navigation.addListener('beforeRemove', () => {
        const latest = leaveStateRef.current
        const writes = reviewCompletionsOnLeave({
          openedKinds: [...openedKindsRef.current],
          remainingCounts: {
            startTheDay: remainingCards(latest.cardsByKind.startTheDay, exhaustedRef.current.startTheDay),
            closeOut: remainingCards(latest.cardsByKind.closeOut, exhaustedRef.current.closeOut),
            weeklyReview: latest.weeklyRemaining,
          },
          emptiedKinds: [
            ...filter(REVIEW_DAY_KINDS, (kind) => !isEmpty(exhaustedRef.current[kind])),
            ...(latest.weeklyEmptied ? [REVIEW_KIND.weeklyReview] : []),
          ],
          season: latest.season && { ...latest.season, nowMs: Date.now(), timezone: getUserTimezone() },
        })
        forEach(writes, (write) => {
          void latest.completeReview(write).catch(() => undefined)
        })
      }),
    [navigation],
  )

  const [overdueCelebration, setOverdueCelebration] = useState<ReviewKind | null>(null)

  const markExhausted = useCallback((kind: ReviewKind, variant: CatchUpStackVariant) => {
    const set = exhaustedRef.current[kind] ?? new Set<CatchUpStackVariant>()
    set.add(variant)
    exhaustedRef.current[kind] = set
    if (variant === 'overdue') {
      setOverdueCelebration(kind)
      setTimeout(() => {
        setOverdueCelebration(null)
      }, 2200)
    }
  }, [])

  // Cards decided in each stack, so the tab count drops before the server catches up.
  const [decidedByStack, setDecidedByStack] = useState<Partial<Record<string, string[]>>>({})
  const decidedHandlers = useMemo(() => {
    const handler = (key: string) => (ids: string[]) =>
      setDecidedByStack((previous) => (isEmpty(ids) && !previous[key] ? previous : { ...previous, [key]: ids }))
    return {
      startTheDay: {
        overdue: handler('startTheDay:overdue'),
        dueToday: handler('startTheDay:dueToday'),
      },
      closeOut: {
        overdue: handler('closeOut:overdue'),
        dueToday: handler('closeOut:dueToday'),
      },
    } satisfies Record<ReviewCardKind, Record<CatchUpStackVariant, (ids: string[]) => void>>
  }, [])

  const openSettings = useCallback(() => {
    settingsRef.current?.present()
  }, [])

  const excludedTeamIds =
    activeKind === REVIEW_KIND.weeklyReview ? weekly.excludedTeamIds : cardsByKind[activeKind].excludedTeamIds
  const weeklyEmpty = weekly.isLoaded && !weeklySession.view.hasCards && weeklySession.view.finished

  return (
    <BottomSheetModalProvider>
      <View style={stackScreenRootStyle}>
        <SafeAreaView style={stackScreenRootStyle} className="flex-1 bg-app">
          <View className="flex-row items-center justify-between px-3 py-2 border-b border-line min-h-[52px]">
            <StackBackButton onPress={() => router.back()} />
            <Text className="text-base font-semibold" style={catchUpTitleTextStyle}>
              {REVIEW_KIND_LABELS[activeKind]}
            </Text>
            {orgId ? (
              <Pressable
                onPress={openSettings}
                hitSlop={8}
                className="min-h-11 min-w-11 justify-center items-end"
                accessibilityRole="button"
                accessibilityLabel="Settings"
              >
                <Settings size={22} color={colors.text} />
              </Pressable>
            ) : (
              <View className="min-h-11 min-w-11" />
            )}
          </View>

          <View className="flex-row px-3 pt-2 gap-2" accessibilityRole="tablist">
            {map(reviewScreenTabs(), (kind) => {
              const selected = kind === activeKind
              const count =
                kind === REVIEW_KIND.weeklyReview
                  ? weekly.isLoaded
                    ? weeklySession.remainingCount
                    : null
                  : cardsByKind[kind].isLoaded
                    ? reviewCardsLeft(cardsByKind[kind], [
                        ...(decidedByStack[`${kind}:overdue`] ?? []),
                        ...(decidedByStack[`${kind}:dueToday`] ?? []),
                      ])
                    : null
              return (
                <Pressable
                  key={kind}
                  onPress={() => setActiveKind(kind)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={REVIEW_KIND_LABELS[kind]}
                  className={`flex-1 min-h-11 items-center justify-center rounded-lg px-1 ${selected ? 'bg-selected' : ''}`}
                >
                  <Text
                    numberOfLines={1}
                    className={`text-sm ${selected ? 'text-primary font-semibold' : 'text-secondary'}`}
                  >
                    {REVIEW_KIND_LABELS[kind]}
                    {count !== null && count > 0 ? ` ${count}` : ''}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          <View style={catchUpScreenBodyStyle}>
            {/* Every kind stays mounted so a card hidden on a Pending write stays hidden across tab switches. */}
            <View
              style={[catchUpScreenBodyStyle, activeKind === REVIEW_KIND.weeklyReview ? null : { display: 'none' }]}
            >
              {weekly.isLoading ? (
                <View style={catchUpScreenBodyStyle} className="items-center justify-center">
                  <ActivityIndicator color={colors.accent} />
                </View>
              ) : weeklyEmpty ? (
                <ReviewEmptyState message={reviewEmptyMessage(REVIEW_KIND.weeklyReview)} />
              ) : weeklySession.view.finished ? (
                <ReviewEmptyState message="Weekly review is done." />
              ) : (
                <RevealScrollView
                  style={stackBodyScrollStyle}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={stackScrollContentStyle}
                >
                  <WeeklyReviewStack session={weeklySession} viewerUserId={me?._id} orgId={orgId} />
                </RevealScrollView>
              )}
            </View>
            {map(REVIEW_DAY_KINDS, (kind) => {
              const cardKind = kind as ReviewCardKind
              const cards = cardsByKind[cardKind]
              const empty = !cards.isLoading && cards.overdueCount + cards.dueTodayCount === 0
              return (
                <View key={kind} style={[catchUpScreenBodyStyle, kind === activeKind ? null : { display: 'none' }]}>
                  {cards.isLoading ? (
                    <View style={catchUpScreenBodyStyle} className="items-center justify-center">
                      <ActivityIndicator color={colors.accent} />
                    </View>
                  ) : empty ? (
                    <ReviewEmptyState message={reviewEmptyMessage(kind)} />
                  ) : (
                    <RevealScrollView
                      style={stackBodyScrollStyle}
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={stackScrollContentStyle}
                    >
                      {overdueCelebration === kind ? (
                        <View className="mb-6 py-3 px-4 rounded-lg bg-card">
                          <Text className="text-base text-center" style={catchUpTitleTextStyle}>
                            Late tasks cleared!
                          </Text>
                        </View>
                      ) : null}

                      {!isEmpty(cards.overdue) ? (
                        <ReviewCardStack
                          tasks={cards.overdue}
                          variant="overdue"
                          kind={cardKind}
                          viewerUserId={me?._id}
                          onExhausted={() => markExhausted(cardKind, 'overdue')}
                          orgId={orgId}
                          onDecidedChange={decidedHandlers[cardKind].overdue}
                        />
                      ) : null}

                      {!isEmpty(cards.dueToday) ? (
                        <ReviewCardStack
                          tasks={cards.dueToday}
                          variant="dueToday"
                          kind={cardKind}
                          viewerUserId={me?._id}
                          onExhausted={() => markExhausted(cardKind, 'dueToday')}
                          orgId={orgId}
                          onDecidedChange={decidedHandlers[cardKind].dueToday}
                        />
                      ) : null}
                    </RevealScrollView>
                  )}
                </View>
              )
            })}
          </View>

          {orgId ? (
            <CatchUpSettings sheetRef={settingsRef} orgId={orgId} teams={teams} excludedTeamIds={excludedTeamIds} />
          ) : null}
        </SafeAreaView>
      </View>
    </BottomSheetModalProvider>
  )
}
