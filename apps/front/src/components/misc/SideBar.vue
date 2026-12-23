<template>
  <aside class="bg-sidebar border-r border-subtle h-full" aria-label="Sidebar">
    <div class="flex flex-col items-center gap-3 py-3">
      <img :src="rail.mark.src" :alt="rail.mark.alt" class="mx-auto h-7 w-7" />
      <UserButton :appearance="clerkAppearance" />
    </div>
    <ul class="flex flex-col items-center gap-1 pt-2">
      <li v-for="element in rail.entries" :key="'sidebar-element-' + element.key">
        <ButtonIcon
          :ariaLabel="`Go to ${element.title}`"
          :icon="RAIL_ICONS[element.icon]"
          :icon-size="20"
          :iconButtonClass="getClass(element)"
          :aria-current="isActive(element) ? 'page' : undefined"
          @click="goTo(element.routeName)"
        />
      </li>
    </ul>
  </aside>
</template>

<script lang="ts" setup>
import { computed, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { UserButton } from '@clerk/vue'
import { useClerkAppearance } from '@/lib/clerk-appearance'
import { find, get, includes } from 'lodash'
import { useTeams } from '@/hooks/team.hooks'
import type { Team } from '@/types/Team'
import ButtonIcon from '@/components/atoms/ButtonIcon.vue'
import { CircleCheckBig, Repeat, Settings } from 'lucide-vue-next'
import { readIconRail, type RailIcon } from '@/logic/taskShell'

const clerkAppearance = useClerkAppearance()

const router = useRouter()

type RailEntry = ReturnType<typeof readIconRail>['entries'][number]

const route = useRoute()
const { teams } = useTeams()
const rail = readIconRail()

const getTeamId = (team: Team | undefined) => team?._id || team?.id || ''

const fallbackTeamId = computed(() => {
  const firstTeam = find(teams.value, (team) => !team.isDeletable) || get(teams.value, 0)
  return getTeamId(firstTeam)
})

const RAIL_ICONS: Record<RailIcon, Component> = {
  tasks: CircleCheckBig,
  habits: Repeat,
  settings: Settings,
}

const isActive = (entry: RailEntry) => includes(entry.activeRouteNames, route.name as string)

const getClass = (entry: RailEntry) =>
  isActive(entry)
    ? 'h-11 w-11 md:h-9 md:w-9 bg-active text-primary'
    : 'h-11 w-11 md:h-9 md:w-9 text-secondary hover:bg-hover hover:text-primary'

const fallbackOrgId = computed(() => {
  const routeOrgId = get(route.params, 'orgId') as string | undefined
  if (routeOrgId) return routeOrgId
  const inboxTeam = find(teams.value, (team) => team.isDeletable === false)
  return get(inboxTeam, 'orgId') ?? get(teams.value, [0, 'orgId']) ?? ''
})

const needsTeamId = ['integrations', 'settings-account', 'settings-contacts']

const goTo = (routeName: string) => {
  if (!routeName.length) return

  const teamId = (route.params.teamId as string) || fallbackTeamId.value
  if (includes(needsTeamId, routeName)) {
    if (!teamId) return
    router.push({ name: routeName, params: { teamId } })
    return
  }

  const orgId = fallbackOrgId.value
  if (!orgId) return

  router.push({ name: routeName, params: { orgId } })
}
</script>
