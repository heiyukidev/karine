import { SlideUpPanel } from '@/components/ui/slide-up-panel'
import {
  applyDueDateCommit,
  applyDueDateDismiss,
  applyDueDateOpen,
  createDueDateSession,
  type DueDateDraftTarget,
} from '@karine/task-logic/composer'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Keyboard, Modal, Platform } from 'react-native'

import { DueDateComposeBody, type DueDateFormApi } from './due-date-compose-body'

function formDueDateDraftTarget(req: DueDateFormApi): DueDateDraftTarget {
  return {
    read: () => {
      const fv = req.form.state.values
      return {
        dueDate: fv.dueDate,
        dueTime: fv.dueTime,
        recurrenceRrule: fv.recurrenceRrule,
        hasDueDate: req.committedHasDueDate,
      }
    },
    apply: (next) => {
      req.form.setFieldValue('dueDate', next.dueDate)
      req.form.setFieldValue('dueTime', next.dueTime)
      req.form.setFieldValue('recurrenceRrule', next.recurrenceRrule)
      req.setHasDueDate(next.hasDueDate)
    },
  }
}

export type DueDatePanelRequest = DueDateFormApi & {
  onClose?: () => void
}

export function DueDatePanel({
  request,
  onDismissComplete,
}: {
  request: DueDatePanelRequest | null
  onDismissComplete: () => void
}) {
  const [panelOpen, setPanelOpen] = useState(false)
  const [activeRequest, setActiveRequest] = useState<DueDatePanelRequest | null>(null)
  const sessionRef = useRef(createDueDateSession())
  const activeRequestRef = useRef(activeRequest)
  activeRequestRef.current = activeRequest
  const [, setStagedTick] = useState(0)

  const bumpStaged = useCallback(() => {
    setStagedTick((n) => n + 1)
  }, [])

  useEffect(() => {
    if (request) {
      setActiveRequest(request)
      setPanelOpen(true)
      applyDueDateOpen(sessionRef.current, formDueDateDraftTarget(request))
      bumpStaged()
    }
  }, [request, bumpStaged])

  useEffect(() => {
    if (!request && panelOpen) {
      setPanelOpen(false)
    }
  }, [request, panelOpen])

  const finishClose = useCallback(() => {
    applyDueDateDismiss(sessionRef.current)
    const onClose = activeRequestRef.current?.onClose
    setActiveRequest(null)
    setPanelOpen(false)
    onDismissComplete()
    if (onClose) {
      requestAnimationFrame(() => onClose())
    }
  }, [onDismissComplete])

  const requestClose = useCallback(() => {
    setPanelOpen(false)
  }, [])

  const handleSave = useCallback(() => {
    applyDueDateCommit(sessionRef.current)
    requestClose()
  }, [requestClose])

  const handleClear = useCallback(() => {
    sessionRef.current.draft?.clearDue()
    bumpStaged()
  }, [bumpStaged])

  const handleDueDateChange = useCallback(
    (d: Date) => {
      sessionRef.current.draft?.setDueDate(d)
      bumpStaged()
    },
    [bumpStaged],
  )

  const handleDueTimeChange = useCallback(
    (d: Date) => {
      sessionRef.current.draft?.setDueTime(d)
      bumpStaged()
    },
    [bumpStaged],
  )

  const handleRruleChange = useCallback(
    (v: string | null) => {
      sessionRef.current.draft?.setRecurrenceRrule(v)
      bumpStaged()
    },
    [bumpStaged],
  )

  const modalVisible = panelOpen
  const staged = sessionRef.current.draft?.staged

  return (
    <Modal
      animationType="none"
      hardwareAccelerated
      onRequestClose={requestClose}
      presentationStyle={Platform.OS === 'ios' ? 'overFullScreen' : undefined}
      statusBarTranslucent
      transparent
      visible={modalVisible}
    >
      <SlideUpPanel visible={panelOpen} onDismiss={finishClose} heightFraction={1} zIndex={50}>
        {activeRequest && staged ? (
          <DueDateComposeBody
            stagedDueDate={staged.dueDate}
            stagedDueTime={staged.dueTime}
            stagedRrule={staged.recurrenceRrule}
            draftHasDueDate={staged.hasDueDate}
            canEditDateTime={activeRequest.canEditDateTime}
            allowClearRecurrence={activeRequest.allowClearRecurrence}
            onDueDateChange={handleDueDateChange}
            onDueTimeChange={handleDueTimeChange}
            onRruleChange={handleRruleChange}
            onClear={handleClear}
            onSave={handleSave}
          />
        ) : null}
      </SlideUpPanel>
    </Modal>
  )
}

export function openDueDatePanelFromKeyboardDismiss(open: () => void) {
  Keyboard.dismiss()
  requestAnimationFrame(open)
}
