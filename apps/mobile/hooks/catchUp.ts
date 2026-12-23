import { useMutation, useQuery } from 'convex/react'
import { api } from '@convex/api'
import { useAuth } from '@clerk/clerk-expo'
import { getUserTimezone } from '@karine/datetime'
import type { ReviewKind, WeeklyReviewSection } from '@karine/types/catch-up'
import { useMemo } from 'react'
import type { ConvexTask } from '@/hooks/tasks'
import { useConvexSocketDown } from '@/hooks/useConvexSocketDown'
import { useClockQuery } from '@/hooks/queryClock'

export type CatchUpTask = ConvexTask & {
  teamName: string
}

/** Review kinds with Late and starting-today cards; Weekly review reads its cards by section. */
export type ReviewCardKind = Exclude<ReviewKind, 'weeklyReview'>

/** One Review kind's cards: `overdue` are Late, `dueToday` start today. */
export const useReviewCards = (orgId: string | undefined, kind: ReviewCardKind) => {
  const data = useClockQuery(
    api.review.listReviewCardsForCurrentUser,
    orgId ? { orgId, timezone: getUserTimezone(), kind } : 'skip',
  )
  const socketDown = useConvexSocketDown()

  const overdue = useMemo(() => (data?.overdue ?? []) as CatchUpTask[], [data?.overdue])
  const dueToday = useMemo(() => (data?.dueToday ?? []) as CatchUpTask[], [data?.dueToday])

  return {
    overdue,
    dueToday,
    overdueCount: data?.overdueCount ?? 0,
    dueTodayCount: data?.dueTodayCount ?? 0,
    excludedTeamIds: data?.excludedTeamIds ?? [],
    isLoaded: data !== undefined,
    isLoading: orgId !== undefined && data === undefined && !socketDown,
  }
}

/** A Stale List card: a `tasks` List with no activity for over 14 days. */
export type StaleListCard = { _id: string; name: string; lastActivityAt: number; ownerIds: string[] }

/** A Habit that fell short of its target in its last finished calendar period. */
export type MissedHabitTargetCard = {
  _id: string
  title: string
  rrule: string
  count: number
  target: number
  periodStartMs: number
  periodEndMs: number
  timezone: string
}

/** A Weekly review card: a Task (No date, Paused Series), a List (Stale Lists) or a Habit (Missed Habit targets). */
export type WeeklyReviewCard = CatchUpTask | StaleListCard | MissedHabitTargetCard

export const isMissedHabitTargetCard = (card: WeeklyReviewCard): card is MissedHabitTargetCard =>
  'target' in card && typeof card.target === 'number'

export type WeeklyReviewSectionCards = Partial<
  Record<WeeklyReviewSection, { cards: WeeklyReviewCard[]; total: number }>
>

/**
 * The Weekly review's cards by section: No date (oldest 15), Stale Lists, Missed Habit targets and
 * Paused Series.
 */
export const useWeeklyReviewCards = (orgId: string | undefined) => {
  const data = useClockQuery(api.review.listWeeklyReviewCardsForCurrentUser, orgId ? { orgId } : 'skip')
  const socketDown = useConvexSocketDown()
  const sections = useMemo(() => (data?.sections ?? {}) as WeeklyReviewSectionCards, [data?.sections])
  return {
    sections,
    excludedTeamIds: data?.excludedTeamIds ?? [],
    isLoaded: data !== undefined,
    isLoading: orgId !== undefined && data === undefined && !socketDown,
  }
}

/** The user's Review times and Review completions; undefined while loading. */
export const useReviewSeason = () => {
  const { isSignedIn } = useAuth()
  return useQuery(api.review.getReviewSeasonForCurrentUser, isSignedIn ? {} : 'skip')
}

export const useCompleteReview = () => useMutation(api.review.completeReviewForCurrentUser)

export const useUpdateCatchUpExcludedTeams = () => useMutation(api.catchUp.updateCatchUpExcludedTeams)
