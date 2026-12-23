import { useEffect, useMemo, useState } from 'react'
import { sumBy, values } from 'lodash'
import { getUserTimezone } from '@karine/datetime'
import { reviewKindsInSeason } from '@karine/task-logic/review-season'
import { useReviewCards, useReviewSeason, useWeeklyReviewCards } from '@/hooks/catchUp'
import {
  buildReviewPickerRows,
  formatReviewBellBadge,
  resolveReviewBellCount,
  type ReviewPickerRow,
} from '@/logic/review'

const SEASON_TICK_MS = 60_000

/** Re-reads the clock each minute so a Review comes into season without a reload. */
const useMinuteClock = (): number => {
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), SEASON_TICK_MS)
    return () => clearInterval(id)
  }, [])
  return nowMs
}

/** The bell's picker rows and badge: card counts per kind, in season by the shared rule and the user's times. */
export function useReviewPicker(orgId: string | undefined): { rows: ReviewPickerRow[]; badge: string | null } {
  const startTheDay = useReviewCards(orgId, 'startTheDay')
  const closeOut = useReviewCards(orgId, 'closeOut')
  const weekly = useWeeklyReviewCards(orgId)
  const season = useReviewSeason()
  const nowMs = useMinuteClock()

  const inSeasonKinds = useMemo(
    () =>
      season
        ? reviewKindsInSeason({
            nowMs,
            timezone: getUserTimezone(),
            reviewTimes: season.reviewTimes,
            completions: season.completions,
          })
        : [],
    [nowMs, season],
  )

  const startTheDayCount = startTheDay.isLoaded ? startTheDay.overdueCount + startTheDay.dueTodayCount : undefined
  const closeOutCount = closeOut.isLoaded ? closeOut.overdueCount + closeOut.dueTodayCount : undefined
  const weeklyCount = weekly.isLoaded ? sumBy(values(weekly.sections), (entry) => entry?.cards.length ?? 0) : undefined
  const rows = useMemo(
    () =>
      buildReviewPickerRows({
        counts: { startTheDay: startTheDayCount, closeOut: closeOutCount, weeklyReview: weeklyCount },
        inSeasonKinds,
      }),
    [closeOutCount, inSeasonKinds, startTheDayCount, weeklyCount],
  )

  return { rows, badge: formatReviewBellBadge(resolveReviewBellCount(rows)) }
}
