<template>
  <div class="max-w-2xl mx-auto px-4 py-6">
    <h1 class="text-3xl font-serif font-normal tracking-tight text-primary mb-1">Integrations</h1>
    <p class="text-base md:text-sm leading-relaxed text-secondary mb-8">
      Manage calendar task sync and connected accounts Karine can use across apps.
    </p>

    <section class="mb-10">
      <h2 class="text-base font-semibold text-primary mb-1">Calendar sync</h2>
      <p class="text-base md:text-sm leading-relaxed text-secondary mb-6">
        Connect your Google Calendar to sync events as tasks.
      </p>

      <div
        v-if="calendarConnectError"
        class="mb-4 rounded-lg bg-danger/15 border border-danger/50 px-4 py-3 text-base md:text-sm text-danger flex items-center gap-2"
      >
        <CircleAlert :size="16" class="shrink-0" />
        <span>{{ calendarConnectError }}</span>
        <button
          aria-label="Dismiss notification"
          class="ml-auto text-danger hover:text-danger active:text-danger min-h-11 min-w-11 flex items-center justify-center"
          type="button"
          @click="calendarConnectError = null"
        >
          <X :size="16" />
        </button>
      </div>

      <div
        v-if="oauthStatus === 'linked'"
        class="mb-4 rounded-lg bg-success/15 border border-success/50 px-4 py-3 text-base md:text-sm text-success flex items-center gap-2"
      >
        <CircleCheck :size="16" class="shrink-0" />
        <span>Google Calendar connected successfully.</span>
        <button
          aria-label="Dismiss notification"
          class="ml-auto text-success hover:text-success active:text-success min-h-11 min-w-11 flex items-center justify-center"
          type="button"
          @click="dismissOauthStatus"
        >
          <X :size="16" />
        </button>
      </div>
      <div
        v-if="oauthStatus === 'error'"
        class="mb-4 rounded-lg bg-danger/15 border border-danger/50 px-4 py-3 text-base md:text-sm text-danger flex items-center gap-2"
      >
        <CircleAlert :size="16" class="shrink-0" />
        <span>{{
          oauthReason === 'missing_scope'
            ? 'Calendar access was not granted. Please reconnect and allow calendar permissions.'
            : 'Failed to connect Google Calendar. Please try again.'
        }}</span>
        <button
          aria-label="Dismiss notification"
          class="ml-auto text-danger hover:text-danger active:text-danger min-h-11 min-w-11 flex items-center justify-center"
          type="button"
          @click="dismissOauthStatus"
        >
          <X :size="16" />
        </button>
      </div>

      <div v-if="isPending" class="flex items-center justify-center py-12">
        <LoaderCircle :size="20" class="animate-spin text-tertiary" />
      </div>

      <div v-else-if="error" class="text-center py-12">
        <TriangleAlert :size="24" class="mx-auto text-danger mb-3" />
        <p class="text-base md:text-sm text-secondary">Failed to load calendar data.</p>
      </div>

      <template v-else>
        <button
          :class="[
            'inline-flex items-center gap-2 px-4 min-h-11 md:min-h-8 rounded-md text-on-accent text-base md:text-sm font-medium transition-colors mb-6',
            isConnectDisabled || isConnectingCalendar
              ? 'pointer-events-none opacity-50 bg-accent'
              : 'bg-accent hover:bg-accent-hover',
          ]"
          type="button"
          :disabled="isConnectDisabled || isConnectingCalendar"
          @click="handleConnectCalendar"
        >
          <LoaderCircle v-if="isConnectingCalendar" :size="16" class="animate-spin" />
          <GoogleGlyph v-else />
          <span>{{ hasAccounts ? 'Connect Another Google Account' : 'Connect Google Calendar' }}</span>
        </button>

        <div v-if="hasAccounts" class="space-y-6">
          <div
            v-for="account in accountsList"
            :key="account._id"
            class="rounded-lg border border-subtle overflow-hidden"
          >
            <div class="flex items-center gap-3 px-4 py-3 border-b">
              <GoogleGlyph class="text-secondary" />
              <span class="text-base md:text-sm font-medium text-primary">{{ account.accountEmail }}</span>
            </div>

            <div
              v-if="!account.isProperlyConnected"
              class="flex items-center gap-2 px-4 py-3 bg-warning/10 border-b border-warning/30 text-base text-warning"
            >
              <TriangleAlert :size="16" class="shrink-0" />
              <span class="flex-1">Missing calendar permissions. Please re-authorize to grant access.</span>
              <button
                class="inline-flex items-center gap-1 px-3 min-h-11 md:min-h-8 rounded-lg bg-warning text-on-accent text-sm font-medium hover:bg-warning/90 active:bg-warning/80 transition-colors disabled:opacity-50"
                type="button"
                :disabled="isConnectingCalendar"
                @click="handleReauthorizeCalendar(account)"
              >
                <RefreshCw :size="14" :class="isConnectingCalendar ? 'animate-spin' : ''" />
                <span>Re-authorize</span>
              </button>
            </div>

            <div v-if="size(get(account, 'calendars', [])) > 0" class="divide-y divide-line-subtle">
              <div
                v-for="calendar in account.calendars"
                :key="calendar._id"
                class="flex flex-wrap items-center gap-3 px-4 py-3"
              >
                <div class="flex-1 min-w-0 basis-40">
                  <p class="text-base md:text-sm text-primary truncate">
                    {{ calendar.calendarName }}
                  </p>
                  <p v-if="getTeamName(calendar.targetTeamId)" class="text-xs text-tertiary mt-0.5">
                    Syncing to: {{ getTeamName(calendar.targetTeamId) }}
                  </p>
                </div>

                <select
                  v-if="size(teams) > 0"
                  :value="calendar.targetTeamId || ''"
                  class="bg-hover rounded-md text-base md:text-sm text-primary px-2 min-h-11 md:min-h-8 max-w-[180px] shrink-0 focus:outline-none focus:ring-2 focus:ring-focus/60"
                  @change="handleTeamChange(calendar, ($event.target as HTMLSelectElement).value)"
                >
                  <option v-for="team in teams" :key="team._id" :value="team._id">
                    {{ team.name }}
                  </option>
                </select>

                <button
                  v-if="isDeveloper && calendar.isSyncActive !== false"
                  class="inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md border text-primary text-sm font-medium hover:bg-hover transition-colors shrink-0 disabled:opacity-50"
                  type="button"
                  :disabled="resyncingCalendarId === calendar._id"
                  :aria-label="`Re-sync ${calendar.calendarName}`"
                  @click="handleResync(calendar)"
                >
                  <RefreshCw :size="14" :class="resyncingCalendarId === calendar._id ? 'animate-spin' : ''" />
                  <span>Re-sync</span>
                </button>

                <!-- handleToggleSync inverts isSyncActive itself, so the emitted boolean is ignored and the thumb stays on the query value. -->
                <Switch
                  :model-value="calendar.isSyncActive !== false"
                  :label="`Toggle sync for ${calendar.calendarName}`"
                  @update:model-value="handleToggleSync(calendar)"
                />
              </div>
            </div>

            <div v-else class="px-4 py-3 text-base text-tertiary">No calendars found for this account.</div>
          </div>
        </div>

        <div v-else class="text-center py-12">
          <CalendarPlus :size="24" class="mx-auto text-tertiary mb-3" />
          <h3 class="text-sm font-medium text-secondary mb-2">No calendars connected</h3>
          <p class="text-base md:text-sm leading-relaxed text-tertiary max-w-md mx-auto">
            Connect your Google Calendar to automatically sync events as tasks.
          </p>
        </div>
      </template>
    </section>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { findInboxTeam, inboxTeamId } from '@karine/task-logic/inbox'
import { find, get, omit, size } from 'lodash'
import { CalendarPlus, CircleAlert, CircleCheck, LoaderCircle, RefreshCw, TriangleAlert, X } from 'lucide-vue-next'
import GoogleGlyph from '@/components/atoms/GoogleGlyph.vue'
import Switch from '@/components/atoms/Switch.vue'
import { useMe } from '@/hooks/me.hooks'
import {
  useGoogleAccounts,
  useUpdateCalendarSync,
  useResyncCalendar,
  useConnectGoogleCalendar,
  useCompleteGoogleCalendarLink,
} from '@/hooks/googleCalendar.hooks'
import { getGoogleCalendarConnectErrorMessage, isSafeGoogleOAuthRedirectUrl } from '@/logic/googleCalendar'
import type { GoogleCalendar, GoogleLinkedCalendar } from '@/types/Integration'

const route = useRoute()
const router = useRouter()
const me = useMe()

const { data: accounts, isPending, error } = useGoogleAccounts()

const accountsList = computed(() => accounts.value ?? [])
const { mutate: updateSync } = useUpdateCalendarSync()
const { mutate: resyncCalendar } = useResyncCalendar()
const { mutate: connectGoogleCalendar, isPending: isConnectingCalendar } = useConnectGoogleCalendar()
const resyncingCalendarId = ref<string | null>(null)
const calendarConnectError = ref<string | null>(null)

const isDeveloper = computed(() => get(window, 'Clerk.user.publicMetadata.is-developer') === true)

const oauthStatus = ref<string | null>((route.query.google as string) || null)
const oauthReason = ref<string | null>((route.query.reason as string) || null)

const { mutate: completeGoogleCalendarLink } = useCompleteGoogleCalendarLink()

const finishGoogleCalendarLink = () => {
  const code = route.query.code
  const state = route.query.state
  if (oauthStatus.value !== 'confirm') return
  router.replace({ query: omit(route.query, ['google', 'code', 'state']) })
  if (typeof code !== 'string' || typeof state !== 'string' || !code || !state) {
    oauthStatus.value = 'error'
    oauthReason.value = !code ? 'missing_code' : 'missing_state'
    return
  }
  completeGoogleCalendarLink(
    { code, state },
    {
      onSuccess: (result) => {
        oauthStatus.value = result.status
        oauthReason.value = result.status === 'error' ? result.reason : null
      },
      onError: () => {
        oauthStatus.value = 'error'
        oauthReason.value = 'auth_failed'
      },
    },
  )
}

finishGoogleCalendarLink()

const dismissOauthStatus = () => {
  oauthStatus.value = null
  oauthReason.value = null
  router.replace({ query: omit(route.query, ['google', 'reason']) })
}

const isConnectDisabled = computed(() => !get(me.value, '_id'))

// A Settings URL without a List: OAuth then comes back to this page on the Org's Inbox List, an address the server
// accepts as a callback.
const settingsOrgId = computed(() => (route.params.orgId as string) || '')
const settingsTeamId = computed(
  () =>
    (route.params.teamId as string) || inboxTeamId(findInboxTeam(teams.value, { orgId: settingsOrgId.value })) || '',
)

const hasAccounts = computed(() => size(accountsList.value) > 0)

const teams = computed(() => get(me.value, 'teams', []))

const getTeamName = (teamId?: string): string | undefined => {
  if (!teamId) return undefined
  const team = find(teams.value, { _id: teamId })
  return get(team, 'name')
}

const handleToggleSync = (calendar: GoogleLinkedCalendar) => {
  if (!calendar._id) return
  updateSync({
    calendarId: calendar._id,
    isSyncActive: calendar.isSyncActive === false,
  })
}

const handleResync = (calendar: GoogleLinkedCalendar) => {
  if (!calendar._id) return
  resyncingCalendarId.value = calendar._id
  resyncCalendar(
    { calendarId: calendar._id },
    {
      onSettled: () => {
        resyncingCalendarId.value = null
      },
    },
  )
}

const handleTeamChange = (calendar: GoogleLinkedCalendar, teamId: string) => {
  if (!calendar._id || !teamId) return
  updateSync({
    calendarId: calendar._id,
    targetTeamId: teamId,
  })
}

const startGoogleCalendarConnect = (loginHint?: string) => {
  const userId = get(me.value, '_id')
  if (!userId) return

  calendarConnectError.value = null
  const orgId = settingsOrgId.value
  const teamId = settingsTeamId.value

  connectGoogleCalendar(
    { userId, orgId, teamId, loginHint },
    {
      onSuccess: (data) => {
        if (!isSafeGoogleOAuthRedirectUrl(data.redirectUrl)) {
          calendarConnectError.value = 'Received an invalid redirect URL. Please try again.'
          return
        }
        window.location.assign(data.redirectUrl)
      },
      onError: (err) => {
        calendarConnectError.value = getGoogleCalendarConnectErrorMessage(err)
      },
    },
  )
}

const handleConnectCalendar = () => {
  startGoogleCalendarConnect()
}

const handleReauthorizeCalendar = (account: GoogleCalendar) => {
  startGoogleCalendarConnect(account.accountEmail || account.email || undefined)
}
</script>
