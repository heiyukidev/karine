import { SlideUpPanel } from '@/components/ui/slide-up-panel'
import { useTeams } from '@/hooks/team'
import { useTags } from '@/hooks/tags'
import { useCaptureForm } from '@/hooks/useCaptureForm'
import { useDeviceUserId } from '@/hooks/auth'
import Constants from 'expo-constants'
import { useGlobalSearchParams, usePathname } from 'expo-router'
import { get, isNil, max, min, omitBy, pick } from 'lodash'
import { usePostHog } from 'posthog-react-native'
import React, { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { Dimensions, Keyboard, Platform, type TextInput as TextInputType } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { type MobileCreateEntryPoint, type TaskFormSheetCreateOptions, type TaskFormSheetDefaults } from './context'
import { CreateComposerBody } from './create-composer-body'
import {
  applyCaptureDismiss,
  applyCaptureOpen,
  createCaptureSheetLifecycle,
  markCaptureCreateSuccess,
  resolveCaptureComposeTeamId,
} from '@/logic/capture/capture-session'
import { useDeviceCopyWatch, useScopedDeviceCopy } from '@/hooks/deviceCopy'
import { getDeviceCopy } from '@/logic/deviceCopy.expo'
import { resolveCaptureInboxTeamId } from '@/logic/capture/captureInbox'
import { resolveOrgIdFromRoute } from '@/logic/routeParams'

const HAS_POSTHOG = Boolean(process.env.EXPO_PUBLIC_POSTHOG_KEY)
const SCREEN_HEIGHT = Dimensions.get('window').height
const CREATE_PANEL_HEIGHT_FALLBACK = 280
const MAX_INNER_HEIGHT_MIN = 160

type CreatePanelInnerProps = {
  hostActive: boolean
  visible: boolean
  session: TaskFormSheetCreateOptions | null
  sheetDefaults: TaskFormSheetDefaults
  createTapStartedAtMsRef: MutableRefObject<number | null>
  onDismiss: () => void
  posthog: ReturnType<typeof usePostHog> | null
}

function CreatePanelInner({
  hostActive,
  visible,
  session,
  sheetDefaults,
  createTapStartedAtMsRef,
  onDismiss,
  posthog,
}: CreatePanelInnerProps) {
  const { teams } = useTeams()
  const { tags } = useTags()
  const userId = useDeviceUserId()
  const pathname = usePathname()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId?: string }>()
  const orgId = resolveOrgIdFromRoute(rawOrgId, pathname)
  const copyLists = useDeviceCopyWatch(useScopedDeviceCopy(userId, orgId ?? ''), { type: 'lists' })
  const inboxTeamId = resolveCaptureInboxTeamId({
    orgId,
    teams,
    lastOrg: userId ? getDeviceCopy().session.lastOrg(userId) : null,
    copyLists,
  })
  const captureDefaults = useMemo(
    () => omitBy({ teamId: resolveCaptureComposeTeamId(sheetDefaults.teamId, inboxTeamId) || undefined }, isNil),
    [sheetDefaults.teamId, inboxTeamId],
  )
  const { bottom: bottomInset, top: topInset } = useSafeAreaInsets()
  const titleInputRef = useRef<TextInputType | null>(null)
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  const [contentHeight, setContentHeight] = useState(0)
  const latencyEmittedRef = useRef(false)
  const hadDraftAtOpenRef = useRef(false)
  const dismissHandledRef = useRef(false)
  const lifecycleRef = useRef(createCaptureSheetLifecycle())
  const sessionRef = useRef(session)
  sessionRef.current = session

  const handleCreateSuccess = useCallback(() => {
    markCaptureCreateSuccess(lifecycleRef.current)
    sessionRef.current?.onCreateSuccess?.()
    Keyboard.dismiss()
    onDismiss()
  }, [onDismiss])

  const taskForm = useCaptureForm({
    defaults: captureDefaults,
    onCreateSuccess: handleCreateSuccess,
    userId,
    orgId,
  })

  const entryPoint: MobileCreateEntryPoint = session?.entryPoint ?? 'unknown'

  const captureFocusLatency = useCallback(() => {
    if (latencyEmittedRef.current || !posthog) return
    const start = createTapStartedAtMsRef.current
    if (start == null) return
    latencyEmittedRef.current = true
    const now = global.performance?.now?.() ?? Date.now()
    const payload: Record<string, string | number | boolean> = {
      entry_point: entryPoint,
      latency_ms: Math.round(now - start),
      platform: Platform.OS,
      had_draft: hadDraftAtOpenRef.current,
    }
    const appVersion = Constants.expoConfig?.version ?? Constants.nativeAppVersion
    if (appVersion) {
      payload.app_version = appVersion
    }
    posthog.capture('mobile_create_focus_latency_measured', payload)
  }, [createTapStartedAtMsRef, entryPoint, posthog])

  useEffect(() => {
    const isOpen = visible && session != null
    const result = applyCaptureOpen(
      lifecycleRef.current,
      {
        isOpen,
        sheetDefaults: pick(sheetDefaults, ['teamId']),
        sessionActive: session != null,
        sessionDefaults: get(session, 'defaults'),
        inboxTeamId: inboxTeamId ?? null,
      },
      taskForm.captureFormPort,
    )

    if (result.sheetOpened) {
      dismissHandledRef.current = false
      hadDraftAtOpenRef.current = result.sheetOpened.hadDraft
      latencyEmittedRef.current = false
    }
  }, [visible, session, sheetDefaults, inboxTeamId, orgId, taskForm.captureFormPort])

  useEffect(() => {
    if (!visible || !session) return
    titleInputRef.current?.focus()
  }, [visible, session])

  // Task edit is a full screen — never leave capture sheet session open underneath it.
  useEffect(() => {
    if (pathname.includes('/task/')) {
      onDismiss()
    }
  }, [pathname, onDismiss])

  useEffect(() => {
    if (!visible) {
      setKeyboardHeight(0)
      setContentHeight(0)
      return
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates.height)
    })
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0)
    })
    return () => {
      showSub.remove()
      hideSub.remove()
    }
  }, [visible])

  const handleContentHeightChange = useCallback((height: number) => {
    setContentHeight(height)
  }, [])

  const panelPaddingBottom = keyboardHeight > 0 ? 12 : Math.max(bottomInset, 12)
  const maxInnerHeight = max([SCREEN_HEIGHT - keyboardHeight - topInset - 24, MAX_INNER_HEIGHT_MIN])
  const innerHeight = contentHeight > 0 ? min([contentHeight, maxInnerHeight]) : 0
  const panelHeight =
    (innerHeight > 0 ? innerHeight : CREATE_PANEL_HEIGHT_FALLBACK - panelPaddingBottom) + panelPaddingBottom

  const handlePanelDismiss = useCallback(() => {
    if (dismissHandledRef.current) return
    dismissHandledRef.current = true

    applyCaptureDismiss(
      lifecycleRef.current,
      {
        meaningfulWorkOptions: {
          tagCatalog: tags,
        },
      },
      taskForm.captureFormPort,
    )

    Keyboard.dismiss()
    onDismiss()
  }, [onDismiss, tags, taskForm.captureFormPort])

  if (!hostActive) {
    return null
  }

  return (
    <SlideUpPanel
      visible={visible}
      onDismiss={handlePanelDismiss}
      panelHeight={panelHeight}
      bottomOffset={keyboardHeight}
      zIndex={40}
    >
      <CreateComposerBody
        taskForm={taskForm}
        titleInputRef={titleInputRef}
        onFocusTitle={captureFocusLatency}
        onContentHeightChange={handleContentHeightChange}
        maxScrollHeight={maxInnerHeight}
        visible={visible}
        interactive={visible}
      />
    </SlideUpPanel>
  )
}

function CreatePanelWithPostHog(props: Omit<CreatePanelInnerProps, 'posthog'>) {
  const posthog = usePostHog()
  return <CreatePanelInner {...props} posthog={posthog} />
}

export function CreatePanel(props: Omit<CreatePanelInnerProps, 'posthog'>) {
  if (HAS_POSTHOG) {
    return <CreatePanelWithPostHog {...props} />
  }
  return <CreatePanelInner {...props} posthog={null} />
}
