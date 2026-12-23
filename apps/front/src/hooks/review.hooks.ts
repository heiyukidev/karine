import { computed, ref, type Ref } from 'vue'
import { useAuth } from '@clerk/vue'
import { useNow } from '@vueuse/core'
import { useConvexMutation } from 'convex-vue'
import type { FunctionArgs, FunctionReturnType } from 'convex/server'
import { api } from '@convex/api'
import { getUserTimezone } from '@karine/datetime'
import { reviewKindsInSeason } from '@karine/task-logic/review-season'
import { REVIEW_KIND, type ReviewCompletionOutcome, type ReviewKind, type ReviewTimes } from '@karine/types/catch-up'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'
import { useQueryAsOfMs } from '@/hooks/useQueryAsOfMs'
import { buildReviewSectionRows, orderReviewCards, weeklyReviewCardCount, type ReviewCardKind } from '@/logic/review'

/** The user's Review times and Review completions, for the in-season rule. */
export function useReviewSeason() {
  const { isSignedIn } = useAuth()
  return useReactiveConvexQuery(
    api.review.getReviewSeasonForCurrentUser,
    {},
    { enabled: computed(() => !!isSignedIn.value) },
  )
}

export function useUpdateReviewTimes() {
  const { mutate } = useConvexMutation(api.users.updateReviewTimesForCurrentUser)

  return async (reviewTimes: Partial<ReviewTimes>) => {
    return await mutate(reviewTimes)
  }
}

/** One Review card as the server sends it: a Task with its List name. */
export type ReviewCardRow = FunctionReturnType<typeof api.review.listReviewCardsForCurrentUser>['overdue'][number]

/** One Review kind's cards: `overdue` holds Late cards, `dueToday` cards starting today. */
export function useReviewCards(
  orgId: Readonly<Ref<string | undefined>>,
  kind: Readonly<Ref<ReviewCardKind | undefined>>,
) {
  const timezone = getUserTimezone()
  const asOfMs = useQueryAsOfMs()
  return useReactiveConvexQuery(
    api.review.listReviewCardsForCurrentUser,
    computed(() => ({
      orgId: orgId.value ?? '',
      timezone,
      kind: kind.value ?? REVIEW_KIND.startTheDay,
      asOfMs: asOfMs.value,
    })),
    { enabled: computed(() => !!orgId.value && !!kind.value) },
  )
}

/** The Weekly review's cards by section: No date (oldest 15), Missed Habit targets and Paused Series. */
export function useWeeklyReviewCards(orgId: Readonly<Ref<string | undefined>>) {
  const asOfMs = useQueryAsOfMs()
  return useReactiveConvexQuery(
    api.review.listWeeklyReviewCardsForCurrentUser,
    computed(() => ({ orgId: orgId.value ?? '', asOfMs: asOfMs.value })),
    { enabled: computed(() => !!orgId.value) },
  )
}

type WeeklyReviewSections = FunctionReturnType<typeof api.review.listWeeklyReviewCardsForCurrentUser>['sections']

/** A Task card (No date, Paused Series). */
export type WeeklyReviewTaskCardRow = WeeklyReviewSections['noDate']['cards'][number]

/** A List gone quiet (Stale Lists). */
export type StaleListCardRow = WeeklyReviewSections['staleLists']['cards'][number]

/** A Habit that fell short of its target in its last finished period. */
export type MissedHabitTargetCardRow = WeeklyReviewSections['missedHabitTargets']['cards'][number]

/** A Weekly review card: a Task (No date, Paused Series), a List (Stale Lists) or a Habit (Missed Habit targets). */
export type WeeklyReviewCardRow = WeeklyReviewTaskCardRow | StaleListCardRow | MissedHabitTargetCardRow

/** A Missed Habit targets card reads as a Habit, not a Task. */
export const isMissedHabitTargetCard = (card: WeeklyReviewCardRow): card is MissedHabitTargetCardRow =>
  'target' in card && typeof card.target === 'number'

/** Online-direct Review Decision write (Frontend ADR 0010): no Pending write, the caller restores on failure. */
export function useApplyReviewDecision() {
  const { mutate } = useConvexMutation(api.review.applyReviewDecisionForCurrentUser)
  return async (args: FunctionArgs<typeof api.review.applyReviewDecisionForCurrentUser>) => await mutate(args)
}

export function useCompleteReview() {
  const { mutate } = useConvexMutation(api.review.completeReviewForCurrentUser)
  return async (kind: ReviewKind, outcome: ReviewCompletionOutcome) => await mutate({ kind, outcome })
}

const SEASON_TICK_MS = 60_000

/** The sidebar Review section: card counts per kind and the in-season rule, re-read each minute. */
export function useReviewSection(
  orgId: Readonly<Ref<string | undefined>>,
  selectedKind: Readonly<Ref<ReviewKind | undefined>>,
) {
  const timezone = getUserTimezone()
  const { data: season } = useReviewSeason()
  const { data: startTheDay } = useReviewCards(orgId, ref(REVIEW_KIND.startTheDay))
  const { data: closeOut } = useReviewCards(orgId, ref(REVIEW_KIND.closeOut))
  const { data: weeklyReview } = useWeeklyReviewCards(orgId)
  const now = useNow({ interval: SEASON_TICK_MS })

  const inSeason = computed<ReviewKind[]>(() => {
    if (!season.value) return []
    return reviewKindsInSeason({
      nowMs: now.value.getTime(),
      timezone,
      reviewTimes: season.value.reviewTimes,
      completions: season.value.completions,
    })
  })

  return computed(() =>
    buildReviewSectionRows({
      counts: {
        [REVIEW_KIND.startTheDay]: orderReviewCards<ReviewCardRow>(startTheDay.value).length,
        [REVIEW_KIND.closeOut]: orderReviewCards<ReviewCardRow>(closeOut.value).length,
        [REVIEW_KIND.weeklyReview]: weeklyReviewCardCount(weeklyReview.value?.sections),
      },
      inSeason: inSeason.value,
      selectedKind: selectedKind.value,
    }),
  )
}
