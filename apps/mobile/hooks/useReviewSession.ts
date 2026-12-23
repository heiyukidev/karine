import { useDeviceUserId } from '@/hooks/auth'
import { useScopedDeviceCopy } from '@/hooks/deviceCopy'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { getUserTimezone, startOfLocalDay } from '@karine/datetime'
import type { ReviewDecision } from '@karine/types/catch-up'
import type { CatchUpTask, ReviewCardKind } from '@/hooks/catchUp'
import {
  catchUpStackView,
  createCatchUpStackSession,
  filterCatchUpTasksByHandledIds,
  type CatchUpStackErrorOutcome,
  type CatchUpStackSession,
  type CatchUpStackSessionSnapshot,
} from '@karine/task-logic/catch-up-chrome'
import { useReviewRefusals } from '@/hooks/useReviewRefusals'
import {
  catchUpCardTargetId,
  REVIEW_DECISION_REFUSED_ERROR,
  snapshotAfterCatchUpRefusal,
} from '@/logic/catchUpRefusedSurface'
import { isCatchUpRefusal } from '@/logic/refusalRouting'
import { reviewErrorAlert } from '@/logic/review'

export type ReviewSession = {
  visible: CatchUpTask[]
  current: CatchUpTask | undefined
  total: number
  index: number
  inFlight: boolean
  inlineError: string | null
  actionsDisabled: boolean
  orgUnavailable: boolean
  /** `date` is the local day `YYYY-MM-DD` for `pickDate`. */
  runDecision: (decision: ReviewDecision, options?: { date?: string }) => Promise<void>
}

const presentCatchUpStackError = (error: CatchUpStackErrorOutcome) => {
  const alert = reviewErrorAlert(error)
  if (alert) Alert.alert(alert.title, alert.message)
}

/**
 * One Review kind's stack: optimistic hide, then a Pending write. A decision the Device copy
 * refuses up front comes back at once; one the server refuses returns the card (ADR-0010 / ADR-0012).
 */
export function useReviewSession(params: {
  tasks: CatchUpTask[]
  orgId?: string
  kind: ReviewCardKind
  onExhausted: () => void
}): ReviewSession {
  const { tasks, orgId, kind, onExhausted } = params
  const authUserId = useDeviceUserId()
  const copy = useScopedDeviceCopy(authUserId, orgId ?? '')
  const [snapshot, setSnapshot] = useState<CatchUpStackSessionSnapshot>(() => ({
    handledIds: new Set(),
    admittedIds: new Set(),
    inFlight: false,
    inlineError: null,
  }))
  const sessionRef = useRef<CatchUpStackSession | null>(null)
  if (sessionRef.current === null) {
    sessionRef.current = createCatchUpStackSession({
      onSnapshotChange: setSnapshot,
    })
  }
  const session = sessionRef.current
  const onExhaustedRef = useRef(onExhausted)
  onExhaustedRef.current = onExhausted
  const exhaustedSentRef = useRef(false)

  const timeZone = useMemo(() => getUserTimezone(), [])
  // A refused Pending write returns its card, and one refused while this stack is open says so under it.
  const refusals = useReviewRefusals(copy.refusals, isCatchUpRefusal)

  const effectiveSnapshot = useMemo(
    (): CatchUpStackSessionSnapshot => snapshotAfterCatchUpRefusal(snapshot, refusals.returnedTargetIds),
    [refusals.returnedTargetIds, snapshot],
  )

  // Exhaust from the presentation handled set so a refused Catch Up card can return
  // without the chrome session still treating it as gone (ADR-0010 / ADR-0012).
  useEffect(() => {
    const visible = filterCatchUpTasksByHandledIds(tasks, effectiveSnapshot.handledIds)
    if (visible.length > 0) {
      exhaustedSentRef.current = false
      return
    }
    if (tasks.length > 0 && !effectiveSnapshot.inFlight && !exhaustedSentRef.current) {
      exhaustedSentRef.current = true
      onExhaustedRef.current()
    }
  }, [effectiveSnapshot.handledIds, effectiveSnapshot.inFlight, tasks])
  const view = useMemo(() => catchUpStackView(tasks, orgId, effectiveSnapshot), [effectiveSnapshot, orgId, tasks])

  const dismissRefusal = refusals.dismiss
  const runDecision = useCallback(
    async (decision: ReviewDecision, options?: { date?: string }) => {
      const taskId = view.current?._id !== undefined ? String(view.current._id) : undefined
      if (taskId) dismissRefusal(catchUpCardTargetId(taskId))
      const hidden = session.hide({
        orgId,
        taskId,
        decision,
        timezone: timeZone,
      })

      if (hidden.status !== 'hidden') {
        presentCatchUpStackError(hidden.error)
        return
      }

      const result = copy.write({
        type: 'catchUp',
        taskId: hidden.applyArgs.taskId,
        decision: hidden.applyArgs.decision,
        timezone: hidden.applyArgs.timezone,
        kind,
        date: options?.date,
        startOfTodayMs: startOfLocalDay(Date.now(), timeZone),
      })
      if (result.ok) {
        session.settle({ ok: true })
        return
      }
      presentCatchUpStackError(session.settle({ ok: false }).error)
    },
    [copy, dismissRefusal, kind, orgId, session, timeZone, view.current?._id],
  )

  return {
    ...view,
    inlineError:
      view.inlineError ??
      (view.current && refusals.freshTargetIds.includes(catchUpCardTargetId(String(view.current._id)))
        ? REVIEW_DECISION_REFUSED_ERROR
        : null),
    runDecision,
  }
}
