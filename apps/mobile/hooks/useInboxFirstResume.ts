import { useEffect, useRef } from 'react'
import { AppState, type AppStateStatus } from 'react-native'
import * as Notifications from 'expo-notifications'
import { useGlobalSearchParams, usePathname, useRouter, type Href } from 'expo-router'
import { useAuth, useUser } from '@clerk/clerk-expo'
import { assign, castArray, head } from 'lodash'
import { useTaskFormSheet } from '@/components/tasks/task-form-sheet'
import { useDeviceUserId, useIsProfileLoaded } from '@/hooks/auth'
import { applyResumeOrgEntry } from '@/logic/orgEntry'
import { getDeviceCopy } from '@/logic/deviceCopy.expo'
import { getTaskEditRoute } from '@/logic/routes'
import { useTeams } from '@/hooks/team'
import { lastVisit } from '@/lib/lastVisit'

export const useInboxFirstResume = () => {
  const router = useRouter()
  const pathname = usePathname()
  const { orgId: rawOrgId } = useGlobalSearchParams<{
    orgId: string | string[]
  }>()
  const orgId = head(castArray(rawOrgId))
  const { teams, isLoading: teamsLoading } = useTeams()
  const { isLoaded: clerkIsLoaded } = useUser()
  const { isSignedIn } = useAuth()
  const copyUserId = useDeviceUserId()
  const isProfileLoaded = useIsProfileLoaded()
  const liveProfile = Boolean(isSignedIn) && isProfileLoaded
  const lastOrg = copyUserId !== '' ? getDeviceCopy().session.lastOrg(copyUserId) : null
  // Until the profile loads, the Inbox comes from the device copy.
  const deviceCopyInboxTeamId =
    !liveProfile && lastOrg && lastOrg.orgId === orgId ? (lastOrg.inboxTeamId ?? undefined) : undefined
  const { openCreate, dismiss } = useTaskFormSheet()
  const backgroundEnteredAtRef = useRef<number | null>(null)
  const coldStartHandledOrgIdRef = useRef<string | null>(null)

  const ports = {
    dismissCapture: dismiss,
    openCapture: openCreate,
    replaceRoute: (href: string) => {
      router.replace(href as Href)
    },
  }

  useEffect(() => {
    if (!orgId) return

    let cancelled = false

    void lastVisit.awayBeforeLaunchMs().then((coldStartAwayMs) => {
      if (cancelled) {
        return
      }
      return applyResumeOrgEntry(
        {
          rawOrgId,
          pathname,
          teams,
          teamsLoading,
          clerkIsLoaded,
          isProfileLoaded: liveProfile,
          backgroundMs: null,
          coldStartAwayMs,
          coldStartHandledOrgId: coldStartHandledOrgIdRef.current,
          deviceCopyInboxTeamId,
        },
        assign({}, ports, {
          isCancelled: () => cancelled,
          markColdStartHandled: () => {
            coldStartHandledOrgIdRef.current = orgId
          },
          openTask: (taskId: string) => {
            if (cancelled) {
              return
            }
            router.push(getTaskEditRoute(orgId, taskId) as Href)
            void Notifications.clearLastNotificationResponseAsync()
          },
        }),
      )
    })

    return () => {
      cancelled = true
    }
  }, [
    orgId,
    rawOrgId,
    pathname,
    teams,
    teamsLoading,
    clerkIsLoaded,
    liveProfile,
    router,
    openCreate,
    dismiss,
    deviceCopyInboxTeamId,
  ])

  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'background') {
        backgroundEnteredAtRef.current = Date.now()
        lastVisit.rememberLeft(backgroundEnteredAtRef.current)
        return
      }

      if (nextState !== 'active' || backgroundEnteredAtRef.current === null) {
        return
      }

      const backgroundMs = Date.now() - backgroundEnteredAtRef.current
      backgroundEnteredAtRef.current = null

      void applyResumeOrgEntry(
        {
          rawOrgId,
          pathname,
          teams,
          teamsLoading,
          clerkIsLoaded,
          isProfileLoaded: liveProfile,
          backgroundMs,
          coldStartHandledOrgId: coldStartHandledOrgIdRef.current,
          deviceCopyInboxTeamId,
        },
        ports,
      )
    }

    const subscription = AppState.addEventListener('change', handleAppStateChange)
    return () => subscription.remove()
  }, [
    rawOrgId,
    pathname,
    teams,
    teamsLoading,
    clerkIsLoaded,
    liveProfile,
    router,
    openCreate,
    dismiss,
    deviceCopyInboxTeamId,
  ])
}
