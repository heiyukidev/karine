import { useMutation } from '@tanstack/vue-query'
import { computed } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { useAuth } from '@clerk/vue'
import { isUndefined, omitBy, trim } from 'lodash'

import { api } from '@convex/api'
import { getAxiosInstance } from '@/middlewares/auth'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export function useGoogleAccounts() {
  const { isSignedIn } = useAuth()

  return useReactiveConvexQuery(
    api.googleAccounts.listAccountsForCurrentUser,
    {},
    {
      enabled: computed(() => isSignedIn.value === true),
    },
  )
}

export function useUpdateCalendarSync() {
  const { mutate: convexMutate } = useConvexMutation(api.googleCalendars.updateCalendarSyncForCurrentUser)

  return {
    mutate: async (input: { calendarId: string; isSyncActive?: boolean; targetTeamId?: string }) => {
      if (input.targetTeamId !== undefined) {
        const axios = await getAxiosInstance()
        const { data } = await axios.patch(
          `google-events/calendars/${input.calendarId}/sync`,
          omitBy(
            {
              isSyncActive: input.isSyncActive,
              targetTeamId: input.targetTeamId,
            },
            isUndefined,
          ),
        )
        return data
      }

      return await convexMutate({
        calendarId: input.calendarId,
        ...(input.isSyncActive !== undefined ? { isSyncActive: input.isSyncActive } : {}),
      })
    },
  }
}

export function useResyncCalendar() {
  return useMutation({
    mutationFn: async ({ calendarId }: { calendarId: string }) => {
      const axios = await getAxiosInstance()
      const { data } = await axios.post(`google-events/calendars/${calendarId}/resync`)
      return data
    },
  })
}

export function useConnectGoogleCalendar() {
  return useMutation({
    mutationFn: async ({
      userId,
      orgId,
      teamId,
      loginHint,
    }: {
      userId: string
      orgId: string
      teamId: string
      loginHint?: string
    }) => {
      const axios = await getAxiosInstance()
      const params = new URLSearchParams({
        orgId,
        teamId,
        format: 'json',
      })
      const hint = trim(loginHint ?? '')
      if (hint) {
        params.set('login_hint', hint)
      }
      const { data } = await axios.get(`integrations/calendar/link/${userId}?${params.toString()}`)
      return data as { redirectUrl: string }
    },
  })
}

export type GoogleCalendarLinkResult = { status: 'linked' } | { status: 'error'; reason: string }

export function useCompleteGoogleCalendarLink() {
  return useMutation({
    mutationFn: async ({ code, state }: { code: string; state: string }) => {
      const axios = await getAxiosInstance()
      const { data } = await axios.post('integrations/calendar/complete', { code, state })
      return data as GoogleCalendarLinkResult
    },
  })
}
