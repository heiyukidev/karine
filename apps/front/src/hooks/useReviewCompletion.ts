import { onBeforeUnmount, ref } from 'vue'
import { useAuth } from '@clerk/vue'
import { useEventListener } from '@vueuse/core'
import { notify } from '@/lib/toast'
import { getUserTimezone } from '@karine/datetime'
import { shouldRecordLeaveDismissal } from '@karine/task-logic/review-season'
import { REVIEW_COMPLETION_OUTCOME, type ReviewCompletionOutcome, type ReviewKind } from '@karine/types/catch-up'
import { useCompleteReview, useReviewSeason } from '@/hooks/review.hooks'
import { completeReviewOnUnload } from '@/logic/reviewUnload'

export const REVIEW_COMPLETION_ERROR = "Couldn't save the review. Try again."

/**
 * One Review kind's completion: finishing and End review always record it; leaving for another
 * kind or page, or closing or reloading the tab, records a dismissal only while the kind is in
 * season (ADR-0032). Whichever leave fires first records; the other sees it completed.
 */
export function useReviewCompletion(kind: ReviewKind) {
  const timezone = getUserTimezone()
  const completeReview = useCompleteReview()
  const { getToken } = useAuth()
  const { data: season } = useReviewSeason()
  const completedOutcome = ref<ReviewCompletionOutcome | null>(null)
  const isCompleting = ref(false)

  const complete = async (outcome: ReviewCompletionOutcome): Promise<boolean> => {
    if (completedOutcome.value || isCompleting.value) return false
    isCompleting.value = true
    try {
      await completeReview(kind, outcome)
      completedOutcome.value = outcome
      return true
    } catch {
      notify({ title: REVIEW_COMPLETION_ERROR, type: 'error' })
      return false
    } finally {
      isCompleting.value = false
    }
  }

  const leaveDismissalDue = (): boolean =>
    !completedOutcome.value &&
    !isCompleting.value &&
    shouldRecordLeaveDismissal(kind, season.value && { ...season.value, nowMs: Date.now(), timezone })

  onBeforeUnmount(() => {
    if (leaveDismissalDue()) void complete(REVIEW_COMPLETION_OUTCOME.dismissed)
  })

  // Unmount never runs on tab close or reload; `pagehide` does.
  useEventListener(window, 'pagehide', () => {
    if (!leaveDismissalDue()) return
    completedOutcome.value = REVIEW_COMPLETION_OUTCOME.dismissed
    void completeReviewOnUnload(
      {
        convexUrl: import.meta.env.VITE_CONVEX_URL,
        getToken: async () => (await getToken.value({ template: 'convex' })) ?? null,
        fetch: window.fetch.bind(window),
      },
      { kind, outcome: REVIEW_COMPLETION_OUTCOME.dismissed },
    ).catch(() => undefined)
  })

  return { completedOutcome, isCompleting, complete }
}
