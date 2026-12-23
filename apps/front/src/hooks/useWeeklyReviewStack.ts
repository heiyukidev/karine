import { computed, ref, shallowRef, watch, type Ref } from 'vue'
import { useRouter } from 'vue-router'
import { notify } from '@/lib/toast'
import { useConvexMutation } from 'convex-vue'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import { getUserTimezone } from '@karine/datetime'
import { WEEKLY_REVIEW_WRITE_ERROR } from '@karine/task-logic/catch-up-chrome'
import {
  admitWeeklyReviewCards,
  createWeeklyReviewSession,
  handleWeeklyReviewCard,
  skipWeeklyReviewSection,
  unhandleWeeklyReviewCard,
  weeklyReviewShouldFinish,
  weeklyReviewView,
  type WeeklyReviewSource,
} from '@karine/task-logic/weekly-review'
import {
  MISSED_HABIT_TARGET_DECISION,
  PAUSED_SERIES_DECISION,
  REVIEW_COMPLETION_OUTCOME,
  REVIEW_KIND,
  STALE_LIST_DECISION,
  WEEKLY_REVIEW_SECTION,
  type ReviewDecision,
  type WeeklyReviewDecision,
} from '@karine/types/catch-up'
import { useMe } from '@/hooks/me.hooks'
import { useApplyReviewDecision, useWeeklyReviewCards, type WeeklyReviewCardRow } from '@/hooks/review.hooks'
import { useReenableSeries } from '@/hooks/task.hooks'
import { useArchiveTeam, useUpdateTeam } from '@/hooks/team.hooks'
import { weeklyReviewCardDecisionControls } from '@/logic/review'
import { useReviewCompletion } from '@/hooks/useReviewCompletion'

/** Sections whose keep writes nothing: the card just leaves this session. */
const KEEP_WRITES_NOTHING: ReadonlySet<string> = new Set([
  WEEKLY_REVIEW_SECTION.staleLists,
  WEEKLY_REVIEW_SECTION.missedHabitTargets,
  WEEKLY_REVIEW_SECTION.pausedSeries,
])

/**
 * The Weekly review on the web: sections in order, each skippable, with section progress.
 * No date cards take Review Decisions; Paused Series cards resume or archive through the
 * dedicated Series writes. Stale List cards archive or become a Collection through the List
 * archive and List kind writes (owner only); open goes to the List. Missed Habit targets cards
 * lower the target or end the Habit through the Habit writes. Keep on a Paused Series, Stale
 * List or Habit card writes nothing. Every write is online-direct; a failed
 * write puts the card back with an error toast. Completion follows `useReviewCompletion`.
 */
export function useWeeklyReviewStack(params: { orgId: Readonly<Ref<string | undefined>> }) {
  const { orgId } = params
  const timezone = getUserTimezone()
  const me = useMe()
  const { data, isPending } = useWeeklyReviewCards(orgId)
  const applyDecision = useApplyReviewDecision()
  const { mutate: reenableSeries } = useReenableSeries()
  const { mutate: archiveTask } = useConvexMutation(api.tasks.archiveForCurrentUser)
  const { mutate: editHabit } = useConvexMutation(api.habitLedger.edit)
  const { mutate: endHabit } = useConvexMutation(api.habitLedger.end)
  const { completedOutcome, isCompleting, complete } = useReviewCompletion(REVIEW_KIND.weeklyReview)
  const archiveList = useArchiveTeam()
  const updateList = useUpdateTeam()
  const router = useRouter()

  const session = shallowRef(createWeeklyReviewSession())
  const sections = computed<WeeklyReviewSource<WeeklyReviewCardRow>>(() => data.value?.sections ?? {})
  watch(
    sections,
    (next) => {
      session.value = admitWeeklyReviewCards(session.value, next)
    },
    { immediate: true },
  )

  const view = computed(() => weeklyReviewView(session.value, sections.value))
  const controls = computed(() =>
    view.value.current && view.value.currentCard
      ? weeklyReviewCardDecisionControls(view.value.current.section, view.value.currentCard, me.value?._id || undefined)
      : [],
  )

  const inFlight = ref(false)
  const actionsDisabled = computed(() => !orgId.value || inFlight.value)

  const write = async (section: string, decision: WeeklyReviewDecision, taskId: string, value?: string) => {
    if (section === WEEKLY_REVIEW_SECTION.staleLists) {
      if (decision === STALE_LIST_DECISION.archive) await archiveList(taskId)
      if (decision === STALE_LIST_DECISION.markCollection) await updateList(taskId, { kind: 'collection' })
      return
    }
    if (section === WEEKLY_REVIEW_SECTION.missedHabitTargets) {
      const habitId = taskId as Id<'habits'>
      if (decision === MISSED_HABIT_TARGET_DECISION.lowerTarget) await editHabit({ habitId, target: Number(value) })
      if (decision === MISSED_HABIT_TARGET_DECISION.end) await endHabit({ habitId })
      return
    }
    const date = value
    if (section === WEEKLY_REVIEW_SECTION.pausedSeries) {
      if (decision === PAUSED_SERIES_DECISION.resume) await reenableSeries({ taskId })
      if (decision === PAUSED_SERIES_DECISION.archive) await archiveTask({ taskId })
      return
    }
    await applyDecision({
      orgId: orgId.value ?? '',
      kind: REVIEW_KIND.weeklyReview,
      decision: decision as ReviewDecision,
      taskId,
      timezone,
      ...(date ? { date } : {}),
    })
  }

  /** `value` is the picked date for Pick date, or the new target for Lower target. */
  const run = async (decision: WeeklyReviewDecision, value?: string): Promise<void> => {
    const section = view.value.current?.section
    const card = view.value.currentCard
    if (!section || !card || actionsDisabled.value) return
    const taskId = String(card._id)
    session.value = handleWeeklyReviewCard(session.value, taskId)
    if (KEEP_WRITES_NOTHING.has(section) && decision === PAUSED_SERIES_DECISION.keep) return
    if (section === WEEKLY_REVIEW_SECTION.staleLists && decision === STALE_LIST_DECISION.open) {
      void router.push({ name: 'tasks', params: { orgId: orgId.value ?? '', teamId: taskId } })
      return
    }
    inFlight.value = true
    try {
      await write(section, decision, taskId, value)
    } catch {
      session.value = unhandleWeeklyReviewCard(session.value, taskId)
      notify({ title: WEEKLY_REVIEW_WRITE_ERROR, type: 'error' })
    } finally {
      inFlight.value = false
    }
  }

  const skipSection = () => {
    const section = view.value.current?.section
    if (!section || inFlight.value) return
    session.value = skipWeeklyReviewSection(session.value, section)
  }

  watch(
    () => weeklyReviewShouldFinish(view.value) && !inFlight.value,
    (shouldFinish) => {
      if (shouldFinish) void complete(REVIEW_COMPLETION_OUTCOME.finished)
    },
    { immediate: true },
  )

  return {
    view,
    controls,
    actionsDisabled,
    isLoading: computed(() => isPending.value && data.value === undefined),
    completedOutcome,
    isCompleting,
    run,
    skipSection,
    finish: () => complete(REVIEW_COMPLETION_OUTCOME.finished),
    dismiss: () => complete(REVIEW_COMPLETION_OUTCOME.dismissed),
  }
}
