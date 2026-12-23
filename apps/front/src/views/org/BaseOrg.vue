<template>
  <div ref="swipeContainerRef" class="flex h-screen overflow-hidden bg-app">
    <OrgSidebar v-model="isDrawerOpen" />
    <div class="flex-1 flex flex-col overflow-hidden bg-app">
      <OrgTopBar class="flex-shrink-0" @open-menu="isDrawerOpen = true" />
      <div class="flex-1 min-h-0 overflow-y-auto">
        <router-view />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSwipe } from '@vueuse/core'

import OrgSidebar from '@/components/misc/OrgSidebar.vue'
import OrgTopBar from '@/components/misc/OrgTopBar.vue'
import { useTeams } from '@/hooks/team.hooks'
import { planOrgParamCorrection } from '@/logic/orgMembership'

const route = useRoute()
const router = useRouter()
const { teams, isPending: isTeamsPending } = useTeams()
const isDrawerOpen = ref(false)
const swipeContainerRef = ref<HTMLElement | null>(null)

const EDGE_SWIPE_START_MAX_X = 28
const OPEN_SWIPE_MIN_DISTANCE_X = 56
const OPEN_SWIPE_MAX_DISTANCE_Y = 48
const LIST_ROUTE_NAMES = new Set([
  'tasks',
  'dashboard',
  'org-tasks-inbox',
  'org-tasks-today',
  'org-tasks-next-seven-days',
  'org-tasks-archived',
  'org-tasks-completed',
  'org-tasks-tag',
])

const isTaskEditRoute = computed(() => {
  const routeName = route.name as string | undefined
  return !!routeName && routeName.includes('edit-task')
})

const isListRoute = computed(() => {
  const routeName = route.name as string | undefined
  return !!routeName && LIST_ROUTE_NAMES.has(routeName)
})

const shouldBlockNativeBackSwipe = (event: TouchEvent): boolean => {
  if (isDrawerOpen.value || !isListRoute.value || isTaskEditRoute.value) {
    return false
  }

  const touch = event.touches[0]
  return !!touch && touch.clientX <= EDGE_SWIPE_START_MAX_X
}

const { direction, lengthX, lengthY, coordsStart } = useSwipe(swipeContainerRef, {
  passive: false,
  threshold: OPEN_SWIPE_MIN_DISTANCE_X,
  onSwipeStart: (event) => {
    if (shouldBlockNativeBackSwipe(event)) {
      event.preventDefault()
    }
  },
  onSwipeEnd: () => {
    if (isDrawerOpen.value || isTaskEditRoute.value) return

    const startsFromEdge = coordsStart.x <= EDGE_SWIPE_START_MAX_X
    const isHorizontalEnough = Math.abs(lengthY.value) <= OPEN_SWIPE_MAX_DISTANCE_Y
    const swipedRight = direction.value === 'right' && Math.abs(lengthX.value) >= OPEN_SWIPE_MIN_DISTANCE_X

    if (startsFromEdge && isHorizontalEnough && swipedRight) {
      isDrawerOpen.value = true
    }
  },
})

watch(
  () => route.fullPath,
  () => {
    isDrawerOpen.value = false
  },
)

watch(
  () => [route.params.orgId, teams.value, isTeamsPending.value] as const,
  ([orgId, nextTeams, teamsPending]) => {
    const plan = planOrgParamCorrection({
      routeOrgId: orgId as string | undefined,
      teams: nextTeams,
      teamsLoaded: !teamsPending,
    })
    if (plan.kind !== 'replaceOrgId') return
    void router.replace({
      name: route.name as string,
      params: { ...route.params, orgId: plan.orgId },
      query: route.query,
      hash: route.hash,
    })
  },
  { immediate: true },
)
</script>
