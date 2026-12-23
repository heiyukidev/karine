import { useDeviceUserId } from '@/hooks/auth'
import { committed, useScopedDeviceCopy } from '@/hooks/deviceCopy'
import { useMutation } from 'convex/react'
import { useRouter } from 'expo-router'
import { api } from '@convex/api'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sumBy } from 'lodash'
import { getUserTimezone, startOfLocalDay } from '@karine/datetime'
import { WEEKLY_REVIEW_WRITE_ERROR } from '@karine/task-logic/catch-up-chrome'
import {
  admitWeeklyReviewCards,
  createWeeklyReviewSession,
  handleWeeklyReviewCard,
  skipWeeklyReviewSection,
  unhandleWeeklyReviewCard,
  weeklyReviewView,
  type WeeklyReviewSession,
  type WeeklyReviewView,
} from '@karine/task-logic/weekly-review'
import {
  MISSED_HABIT_TARGET_DECISION,
  PAUSED_SERIES_DECISION,
  REVIEW_KIND,
  STALE_LIST_DECISION,
  WEEKLY_REVIEW_SECTION,
  type WeeklyReviewDecision,
} from '@karine/types/catch-up'
import type { WeeklyReviewCard, WeeklyReviewSectionCards } from '@/hooks/catchUp'
import type { Id } from '@convex/dataModel'
import { useArchiveTask, useReenableSeries } from '@/hooks/tasks'
import { useUpdateTeam } from '@/hooks/team'
import { useReviewRefusals } from '@/hooks/useReviewRefusals'
import { REVIEW_DECISION_REFUSED_ERROR } from '@/logic/catchUpRefusedSurface'
import { isCatchUpRefusal, type ReviewRefusalMatch } from '@/logic/refusalRouting'
import { getTaskListRoute } from '@/logic/routes'

export type WeeklyReviewSessionState = {
  view: WeeklyReviewView<WeeklyReviewCard>
  /** Cards still waiting in sections not skipped. */
  remainingCount: number
  actionsDisabled: boolean
  /** Why the current card's last decision didn't save, shown under it. */
  inlineError: string | null
  /** `date` is the local day `YYYY-MM-DD` for `pickDate`; `target` the new target for `lowerTarget`. */
  runDecision: (decision: WeeklyReviewDecision, options?: { date?: string; target?: number }) => Promise<void>
  skipSection: () => void
}

/** Sections whose keep writes nothing: the card just leaves this session. */
const KEEP_WRITES_NOTHING: ReadonlySet<string> = new Set([
  WEEKLY_REVIEW_SECTION.staleLists,
  WEEKLY_REVIEW_SECTION.missedHabitTargets,
  WEEKLY_REVIEW_SECTION.pausedSeries,
])

/**
 * The Weekly review on mobile. No date decisions go through the Catch Up Pending write with
 * kind weeklyReview; Paused Series resume and archive through the Series Pending writes; a
 * Paused Series keep writes nothing. Stale List cards: mark as Collection goes through the List
 * edit Pending write, archive is online-direct (there is no List archive Pending write), open
 * goes to the List and keep writes nothing. Missed Habit targets lower the target or end the
 * Habit through the online-direct Habit writes, and keep writes nothing. A refused No date or
 * Paused Series write returns its card (ADR-0010).
 */
export function useWeeklyReviewSession(params: {
  sections: WeeklyReviewSectionCards
  orgId: string | undefined
}): WeeklyReviewSessionState {
  const { sections, orgId } = params
  const authUserId = useDeviceUserId()
  const copy = useScopedDeviceCopy(authUserId, orgId ?? '')
  const reenableSeries = useReenableSeries()
  const archiveTask = useArchiveTask()
  const updateList = useUpdateTeam()
  const archiveList = useMutation(api.teams.archiveForCurrentUser)
  const router = useRouter()
  const editHabit = useMutation(api.habitLedger.edit)
  const endHabit = useMutation(api.habitLedger.end)
  const timeZone = useMemo(() => getUserTimezone(), [])
  const [session, setSession] = useState<WeeklyReviewSession>(createWeeklyReviewSession)
  const [inFlight, setInFlight] = useState(false)
  const [cardError, setCardError] = useState<{ cardId: string; message: string } | null>(null)

  useEffect(() => {
    setSession((prev) => admitWeeklyReviewCards(prev, sections))
  }, [sections])

  // Paused Series resume and archive go through the Series Pending writes, so this screen names
  // the ones it sent to show their refusal under the card instead of the app-wide Alert.
  const seriesSentRef = useRef<Set<string>>(new Set())
  const isWeeklyWrite = useCallback<ReviewRefusalMatch>(
    (refusal) =>
      isCatchUpRefusal(refusal) ||
      ((refusal.intent.type === 'reenableHabit' || refusal.intent.type === 'archiveTask') &&
        seriesSentRef.current.has(refusal.targetId)),
    [],
  )
  // This stack lives as long as the Review screen and matches every Catch Up decision, so a day
  // stack's refusal stays off the Alert even while that stack is not mounted.
  const refusals = useReviewRefusals(copy.refusals, isWeeklyWrite)
  const dismissRefusals = refusals.dismiss

  // A refused No date or Paused Series write returns its card, as in the other Review stacks.
  const effectiveSession = useMemo((): WeeklyReviewSession => {
    let next = session
    for (const id of refusals.returnedTargetIds) {
      if (next.handled.has(id)) next = unhandleWeeklyReviewCard(next, id)
    }
    return next
  }, [refusals.returnedTargetIds, session])

  const view = useMemo(() => weeklyReviewView(effectiveSession, sections), [effectiveSession, sections])
  const remainingCount = sumBy(view.sections, (entry) => (entry.skipped ? 0 : entry.remaining.length))
  const actionsDisabled = !orgId || inFlight

  const writeNoDate = useCallback(
    (decision: WeeklyReviewDecision, taskId: string, date: string | undefined) =>
      committed(
        copy.write({
          type: 'catchUp',
          taskId,
          decision,
          timezone: timeZone,
          kind: REVIEW_KIND.weeklyReview,
          date,
          startOfTodayMs: startOfLocalDay(Date.now(), timeZone),
        }),
      ),
    [copy, timeZone],
  )

  const runDecision = useCallback(
    async (decision: WeeklyReviewDecision, options?: { date?: string; target?: number }) => {
      const section = view.current?.section
      const card = view.currentCard
      if (!section || !card || actionsDisabled) return
      const taskId = String(card._id)
      setCardError(null)
      dismissRefusals(taskId)
      setSession((prev) => handleWeeklyReviewCard(prev, taskId))
      if (KEEP_WRITES_NOTHING.has(section) && decision === PAUSED_SERIES_DECISION.keep) return
      if (section === WEEKLY_REVIEW_SECTION.staleLists && decision === STALE_LIST_DECISION.open) {
        if (orgId) router.push(getTaskListRoute(orgId, { type: 'team', teamId: taskId }))
        return
      }
      setInFlight(true)
      try {
        if (section === WEEKLY_REVIEW_SECTION.staleLists) {
          if (decision === STALE_LIST_DECISION.archive) await archiveList({ teamId: taskId })
          if (decision === STALE_LIST_DECISION.markCollection) await updateList({ teamId: taskId, kind: 'collection' })
        } else if (section === WEEKLY_REVIEW_SECTION.missedHabitTargets) {
          const habitId = taskId as Id<'habits'>
          if (decision === MISSED_HABIT_TARGET_DECISION.lowerTarget) {
            await editHabit({ habitId, target: options?.target ?? 0 })
          }
          if (decision === MISSED_HABIT_TARGET_DECISION.end) await endHabit({ habitId })
        } else if (section === WEEKLY_REVIEW_SECTION.pausedSeries) {
          seriesSentRef.current.add(taskId)
          if (decision === PAUSED_SERIES_DECISION.resume) await reenableSeries({ taskId })
          if (decision === PAUSED_SERIES_DECISION.archive) await archiveTask({ taskId })
        } else {
          await writeNoDate(decision, taskId, options?.date)
        }
      } catch {
        setSession((prev) => unhandleWeeklyReviewCard(prev, taskId))
        setCardError({ cardId: taskId, message: WEEKLY_REVIEW_WRITE_ERROR })
      } finally {
        setInFlight(false)
      }
    },
    [
      actionsDisabled,
      archiveList,
      archiveTask,
      dismissRefusals,
      editHabit,
      endHabit,
      orgId,
      reenableSeries,
      router,
      updateList,
      view.current?.section,
      view.currentCard,
      writeNoDate,
    ],
  )

  const skipSection = useCallback(() => {
    const section = view.current?.section
    if (!section || inFlight) return
    setSession((prev) => skipWeeklyReviewSection(prev, section))
  }, [inFlight, view.current?.section])

  // A write that failed online says why; one refused while this screen is open says so under its returned card.
  const currentCardId = view.currentCard ? String(view.currentCard._id) : null
  const inlineError =
    currentCardId === null
      ? null
      : cardError?.cardId === currentCardId
        ? cardError.message
        : refusals.freshTargetIds.includes(currentCardId)
          ? REVIEW_DECISION_REFUSED_ERROR
          : null

  return { view, remainingCount, actionsDisabled, inlineError, runDecision, skipSection }
}
