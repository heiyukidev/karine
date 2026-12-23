import { computed, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue'
import { notify } from '@/lib/toast'
import { getUserTimezone } from '@karine/datetime'
import {
  catchUpStackView,
  createCatchUpStackSession,
  type CatchUpStackErrorOutcome,
  type CatchUpStackSessionSnapshot,
  type CatchUpStackView,
} from '@karine/task-logic/catch-up-chrome'
import { REVIEW_COMPLETION_OUTCOME, type ReviewDecision } from '@karine/types/catch-up'
import { useMe } from '@/hooks/me.hooks'
import { useApplyReviewDecision, useReviewCards, type ReviewCardRow } from '@/hooks/review.hooks'
import { useReviewCompletion } from '@/hooks/useReviewCompletion'
import {
  orderReviewCards,
  reviewCardDecisionControls,
  reviewStackShouldFinish,
  type ReviewCardBucket,
  type ReviewCardKind,
} from '@/logic/review'

/** A Review card in the stack: the server's row and its Late / Starting today bucket. */
type ReviewStackCard = ReviewCardRow & { bucket: ReviewCardBucket }

const presentStackError = (error: CatchUpStackErrorOutcome) => {
  if (error.alert) {
    notify({ title: error.alert.title, text: error.alert.message, type: 'error' })
    return
  }
  if (error.inlineError) {
    notify({ title: error.inlineError, type: 'error' })
  }
}

/**
 * One Review kind's card stack on the shared stack session: optimistic hide, online-direct
 * write, a failed write restores the card with an error toast. Completion follows `useReviewCompletion`.
 */
export function useReviewStack(params: { orgId: Readonly<Ref<string | undefined>>; kind: ReviewCardKind }) {
  const { orgId, kind } = params
  const timezone = getUserTimezone()
  const me = useMe()
  const { data, isPending } = useReviewCards(orgId, ref(kind))
  const applyDecision = useApplyReviewDecision()
  const { completedOutcome, isCompleting, complete } = useReviewCompletion(kind)

  const snapshot = shallowRef<CatchUpStackSessionSnapshot>({
    handledIds: new Set(),
    admittedIds: new Set(),
    inFlight: false,
    inlineError: null,
  })
  const session = createCatchUpStackSession<ReviewDecision>({
    onSnapshotChange: (next) => {
      snapshot.value = next
    },
  })

  const cards = computed(() => orderReviewCards<ReviewCardRow>(data.value))
  watch(cards, (next) => session.exhaust(next), { immediate: true })

  const view: ComputedRef<CatchUpStackView<ReviewStackCard>> = computed(() =>
    catchUpStackView(cards.value, orgId.value, snapshot.value),
  )
  const controls = computed(() =>
    view.value.current ? reviewCardDecisionControls(kind, view.value.current, me.value?._id || undefined) : [],
  )

  const decidedCount = ref(0)
  const run = async (decision: ReviewDecision, date?: string): Promise<void> => {
    const taskId = view.value.current ? String(view.value.current._id) : undefined
    const hidden = session.hide({ orgId: orgId.value, taskId, decision, timezone })
    if (hidden.status !== 'hidden') {
      presentStackError(hidden.error)
      return
    }
    try {
      await applyDecision({ ...hidden.applyArgs, kind, ...(date ? { date } : {}) })
      session.settle({ ok: true })
      decidedCount.value += 1
    } catch {
      presentStackError(session.settle({ ok: false }).error)
    }
  }

  watch(
    () =>
      reviewStackShouldFinish({
        visibleCount: view.value.visible.length,
        inFlight: view.value.inFlight,
        decidedCount: decidedCount.value,
        completed: completedOutcome.value !== null || isCompleting.value,
      }),
    (shouldFinish) => {
      if (shouldFinish) void complete(REVIEW_COMPLETION_OUTCOME.finished)
    },
  )

  return {
    view,
    controls,
    isLoading: computed(() => isPending.value && data.value === undefined),
    completedOutcome,
    isCompleting,
    run,
    finish: () => complete(REVIEW_COMPLETION_OUTCOME.finished),
    dismiss: () => complete(REVIEW_COMPLETION_OUTCOME.dismissed),
  }
}
