<template>
  <aside class="h-full overflow-y-auto border-r border-subtle bg-sidebar">
    <div v-if="section === 'tasks'" class="flex flex-col py-3">
      <section v-for="(navSection, sectionIndex) in nav.sections" :key="navSection.id">
        <div v-if="sectionIndex > 0" class="mx-4 my-2 border-t border-subtle" />
        <div v-if="navSection.heading" class="pl-5 pr-3 pb-1 pt-1 flex items-center justify-between">
          <span class="text-xs text-tertiary">{{ navSection.heading }}</span>
          <div class="flex items-center">
            <router-link
              v-if="navSection.manage === 'tags' && manageTagsRoute"
              :to="manageTagsRoute"
              class="flex items-center justify-center min-h-11 md:min-h-7 min-w-11 md:min-w-7 rounded-sm text-tertiary hover:text-primary hover:bg-hover transition-colors duration-fast"
              aria-label="Manage tags"
              title="Manage tags"
            >
              <Settings2 :size="16" :stroke-width="1.75" />
            </router-link>
            <button
              v-if="navSection.create"
              type="button"
              class="flex items-center justify-center min-h-11 md:min-h-7 min-w-11 md:min-w-7 rounded-sm text-tertiary hover:text-primary hover:bg-hover transition-colors duration-fast"
              :aria-label="`Create ${navSection.heading.toLowerCase().replace(/s$/, '')}`"
              @click="openSectionCreate(navSection.create)"
            >
              <Plus :size="16" :stroke-width="1.75" />
            </button>
          </div>
        </div>

        <button
          v-if="navSection.rows.length === 0 && navSection.create"
          type="button"
          class="mx-2 flex items-center gap-2.5 w-[calc(100%-1rem)] min-h-11 md:min-h-9 px-3 py-1.5 rounded-md text-base md:text-sm text-tertiary hover:text-secondary hover:bg-hover transition-colors duration-fast"
          @click="openSectionCreate(navSection.create)"
        >
          <Plus :size="16" :stroke-width="1.75" class="shrink-0 text-tertiary" />
          <span>No {{ navSection.heading?.toLowerCase() }} yet</span>
        </button>

        <NavRowFrame
          v-for="{ row, presented } in presentedRows(navSection.rows)"
          :key="row.key"
          :trailing="presented.trailing"
          :selected="row.selected"
          :enabled="row.enabled"
          :menu-label="get(presented, ['menu', 'triggerLabel'], 'Open actions')"
          @activate="goToNavRow(row)"
        >
          <template #leading>
            <component
              :is="navIcon(row.marker.icon)"
              v-if="row.marker.kind === 'icon'"
              :size="16"
              :stroke-width="1.75"
              class="shrink-0 text-secondary"
            />
            <span v-else class="flex h-4 w-4 shrink-0 items-center justify-center">
              <span class="h-2 w-2 rounded-full" :style="{ backgroundColor: row.marker.color }" />
            </span>
          </template>
          <span class="truncate">{{ row.label }}</span>
          <template v-if="presented.menu" #menu>
            <DropdownMenuItem
              v-for="item in presented.menu.items"
              :key="item.kind"
              :class="item.rowClass"
              @select="runNavItem(item)"
            >
              <component :is="item.icon" :size="16" :stroke-width="1.75" class="shrink-0" />
              <span>{{ item.label }}</span>
            </DropdownMenuItem>
          </template>
        </NavRowFrame>
        <ReviewSection v-if="navSection.id === 'start'" :org-id="orgId" />
      </section>
    </div>

    <div v-else-if="section === 'profile'" class="flex flex-col py-3">
      <div class="pl-5 pr-3 pb-1">
        <span class="text-xs text-tertiary"> Settings </span>
      </div>

      <router-link
        v-if="accountSettingsRoute"
        :to="accountSettingsRoute"
        :class="navItemClass(routeName === 'settings-account')"
        :aria-current="routeName === 'settings-account' ? 'page' : undefined"
      >
        <CircleUser :size="16" :stroke-width="1.75" class="shrink-0 text-secondary" />
        <span>Account</span>
      </router-link>

      <router-link
        :to="{ name: 'integrations' }"
        :class="navItemClass(routeName === 'integrations')"
        :aria-current="routeName === 'integrations' ? 'page' : undefined"
      >
        <Settings :size="16" :stroke-width="1.75" class="shrink-0 text-secondary" />
        <span>Settings</span>
      </router-link>

      <router-link
        v-if="contactsSettingsRoute"
        :to="contactsSettingsRoute"
        :class="navItemClass(routeName === 'settings-contacts')"
        :aria-current="routeName === 'settings-contacts' ? 'page' : undefined"
      >
        <Contact :size="16" :stroke-width="1.75" class="shrink-0 text-secondary" />
        <span>Contacts</span>
      </router-link>

      <router-link
        :to="{ name: 'settings-teams' }"
        :class="navItemClass(routeName === 'settings-teams')"
        :aria-current="routeName === 'settings-teams' ? 'page' : undefined"
      >
        <List :size="16" :stroke-width="1.75" class="shrink-0 text-secondary" />
        <span>Lists</span>
      </router-link>

      <router-link
        :to="{ name: 'settings-mcp' }"
        :class="navItemClass(routeName === 'settings-mcp')"
        :aria-current="routeName === 'settings-mcp' ? 'page' : undefined"
      >
        <Plug :size="16" :stroke-width="1.75" class="shrink-0 text-secondary" />
        <span>MCP</span>
      </router-link>

      <router-link
        :to="{ name: 'settings-dashboards' }"
        :class="navItemClass(isFiltersSettingsRoute)"
        :aria-current="isFiltersSettingsRoute ? 'page' : undefined"
      >
        <ListFilter :size="16" :stroke-width="1.75" class="shrink-0 text-secondary" />
        <span>Filters</span>
      </router-link>
    </div>

    <div v-else class="flex-1" />
  </aside>
</template>

<script lang="ts">
function settingsTeamLocation(
  routeName: 'settings-account' | 'settings-contacts' | 'tags',
  orgId: string,
  teamId: string | undefined,
) {
  if (!teamId) return null
  return {
    name: routeName,
    params: { orgId, teamId },
  }
}

export function settingsAccountLocation(orgId: string, teamId: string | undefined) {
  return settingsTeamLocation('settings-account', orgId, teamId)
}

export function settingsContactsLocation(orgId: string, teamId: string | undefined) {
  return settingsTeamLocation('settings-contacts', orgId, teamId)
}

/** The Tags page, where Active and Archived Tags are managed. */
export function manageTagsLocation(orgId: string, teamId: string | undefined) {
  return settingsTeamLocation('tags', orgId, teamId)
}
</script>

<script lang="ts" setup>
import { computed, type Component } from 'vue'
import {
  Archive,
  CalendarCheck,
  CalendarRange,
  Circle,
  CircleCheckBig,
  CircleUser,
  Contact,
  House,
  Inbox,
  List,
  ListFilter,
  Plug,
  Plus,
  Settings,
  Settings2,
  Users,
} from 'lucide-vue-next'
import { useRoute, useRouter } from 'vue-router'
import { compact, get, keyBy, map } from 'lodash'
import { DropdownMenuItem } from 'reka-ui'

import NavRowFrame from '@/components/misc/NavRowFrame.vue'
import ReviewSection from '@/components/review/ReviewSection.vue'
import { navItemClass, presentTasksNavRow, type PresentedNavItem } from '@/components/misc/navTrailing'
import { useDashboards } from '@/hooks/dashboard.hooks'
import { useTags } from '@/hooks/tag.hooks'
import { useTeams, isOptimisticTeamId } from '@/hooks/team.hooks'
import { useTasksNavCensus } from '@/hooks/useTasksNavCensus'
import { buildTasksNavDocument, parseNavCatalog, type TasksNavRow } from '@karine/task-logic/tasks-frame'
import { tasksNavLocation, tasksNavTargetFromRoute } from '@/logic/tasksNavLocation'
import type { Dashboard } from '@/types/Dashboard'
import { TagStatus } from '@karine/types'
import type { Team } from '@/types/Team'
import type { Tag } from '@/types/Tag'

const route = useRoute()
const router = useRouter()
const emit = defineEmits<{
  (event: 'request-close-sidebar'): void
  (event: 'request-open-create-list-modal'): void
  (event: 'request-open-create-task-modal', team: Team): void
  (event: 'request-open-create-filter-modal'): void
  (event: 'request-open-create-tag-modal'): void
  (event: 'request-open-edit-list-modal', team: Team): void
  (event: 'request-open-delete-list-modal', team: Team): void
  (event: 'request-open-edit-filter-modal', filter: Dashboard): void
  (event: 'request-open-delete-filter-modal', filter: Dashboard): void
  (event: 'request-open-edit-tag-modal', tag: Tag): void
  (event: 'request-open-delete-tag-modal', tag: Tag): void
}>()
const { teams } = useTeams()

const getTeamId = (team: { _id?: string; id?: string } | undefined) => team?._id || team?.id || ''

const routeName = computed(() => route.name as string)

const taskRouteNames = [
  'org-home',
  'tasks',
  'edit-task',
  'org-tasks-inbox',
  'org-tasks-shared-inbox',
  'org-tasks-today',
  'org-tasks-next-seven-days',
  'org-tasks-archived',
  'org-tasks-completed',
  'org-tasks-tag',
  'org-tasks-inbox-edit-task',
  'org-tasks-shared-inbox-edit-task',
  'org-tasks-today-edit-task',
  'org-tasks-next-seven-days-edit-task',
  'org-tasks-archived-edit-task',
  'org-tasks-completed-edit-task',
  'org-tasks-tag-edit-task',
  'org-review',
  'dashboard',
  'dashboard-edit-task',
  'tags',
  'edit-tag',
]
const profileRouteNames = [
  'integrations',
  'settings-teams',
  'settings-mcp',
  'settings-account',
  'settings-contacts',
  'settings-dashboards',
  'settings-dashboard-create',
  'settings-dashboard-edit',
  'notifications',
]

const section = computed(() => {
  const name = routeName.value
  if (taskRouteNames.includes(name)) return 'tasks'
  if (profileRouteNames.includes(name)) return 'profile'
  return 'none'
})

const isInboxTeamForOrg = (team: { isDeletable?: boolean; orgId?: string }, resolvedOrgId: string) =>
  team.isDeletable === false && team.orgId === resolvedOrgId

const orgId = computed(() => {
  const routeOrgId = route.params.orgId as string | undefined
  if (routeOrgId) return routeOrgId
  return teams.value[0]?.orgId || ''
})

const inboxTeam = computed(() => teams.value.find((team) => isInboxTeamForOrg(team, orgId.value)))
const userTeams = computed(() =>
  teams.value.filter((team) => team.orgId === orgId.value && !isInboxTeamForOrg(team, orgId.value)),
)
const settingsTeamId = computed(() => inboxTeam.value?._id || inboxTeam.value?.id || userTeams.value[0]?._id)
const accountSettingsRoute = computed(() => settingsAccountLocation(orgId.value, settingsTeamId.value))
const contactsSettingsRoute = computed(() => settingsContactsLocation(orgId.value, settingsTeamId.value))
const manageTagsRoute = computed(() => manageTagsLocation(orgId.value, settingsTeamId.value))
const { data: dashboardsData } = useDashboards(orgId)
const filters = computed<Dashboard[]>(() =>
  [...(dashboardsData.value ?? [])].sort((a, b) => (a._creationTime ?? 0) - (b._creationTime ?? 0)),
)
const { data: tagsData } = useTags({
  status: TagStatus.active,
})
const tags = computed<Tag[]>(() => tagsData.value ?? [])

const isFiltersSettingsRoute = computed(
  () =>
    routeName.value === 'settings-dashboards' ||
    routeName.value === 'settings-dashboard-create' ||
    routeName.value === 'settings-dashboard-edit',
)

const NAV_ICONS: Record<string, Component> = {
  home: House,
  inbox: Inbox,
  today: CalendarCheck,
  'next-7-days': CalendarRange,
  'shared-inbox': Users,
  list: List,
  filter: ListFilter,
  archive: Archive,
  completed: CircleCheckBig,
}

const navIcon = (icon: string): Component => get(NAV_ICONS, icon, Circle)

const catalog = computed(() =>
  parseNavCatalog({
    orgId: orgId.value,
    teams: teams.value,
    filters: filters.value,
    tags: tags.value,
    pendingTeamIds: compact(
      map(teams.value, (team) => {
        const id = getTeamId(team)
        return id && isOptimisticTeamId(id) ? id : null
      }),
    ),
  }),
)

const census = useTasksNavCensus(orgId)

const nav = computed(() =>
  buildTasksNavDocument({
    catalog: catalog.value,
    census: census.value,
    target: tasksNavTargetFromRoute({
      name: route.name,
      params: route.params,
      query: route.query,
    }),
  }),
)

const teamById = computed(() => keyBy(teams.value, (team) => getTeamId(team)))
const filterById = computed(() => keyBy(filters.value, '_id'))
const tagById = computed(() => keyBy(tags.value, (tag) => tag._id || tag.id))

const presentedRows = (rows: readonly TasksNavRow[]) =>
  map(rows, (row) => ({
    row,
    presented: presentTasksNavRow(row, {
      team: (teamId) => get(teamById.value, teamId),
      filter: (filterId) => get(filterById.value, filterId),
      tag: (tagId) => get(tagById.value, tagId),
    }),
  }))

const runNavItem = (item: PresentedNavItem<Team, Dashboard, Tag>) => {
  switch (item.kind) {
    case 'add-task':
      emit('request-open-create-task-modal', item.team)
      return
    case 'edit-list':
      emit('request-open-edit-list-modal', item.team)
      return
    case 'delete-list':
      emit('request-open-delete-list-modal', item.team)
      return
    case 'edit-filter':
      emit('request-open-edit-filter-modal', item.filter)
      return
    case 'delete-filter':
      emit('request-open-delete-filter-modal', item.filter)
      return
    case 'edit-tag':
      emit('request-open-edit-tag-modal', item.tag)
      return
    case 'delete-tag':
      emit('request-open-delete-tag-modal', item.tag)
      return
    default: {
      const unreachable: never = item
      return unreachable
    }
  }
}

const goToNavRow = (row: TasksNavRow) => {
  if (!row.enabled || !orgId.value) return
  const location = tasksNavLocation(row.target, {
    orgId: orgId.value,
    inboxTeamId: get(catalog.value, ['inbox', 'id']) ?? null,
  })
  if (!location) return
  void router.push(location)
}

const openSectionCreate = (kind: 'list' | 'filter' | 'tag') => {
  if (kind === 'list') emit('request-open-create-list-modal')
  if (kind === 'filter') emit('request-open-create-filter-modal')
  if (kind === 'tag') emit('request-open-create-tag-modal')
}
</script>
