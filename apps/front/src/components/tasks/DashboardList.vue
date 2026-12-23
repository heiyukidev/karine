<template>
  <div class="flex flex-col">
    <div class="flex-grow-0">
      <Navbar :show-status-tabs="false" />
    </div>

    <div class="px-4 pt-3 pb-1">
      <div v-if="isLoadingFilters" class="text-base text-tertiary py-2">Loading filters...</div>

      <div v-else-if="sortedFilters.length === 0" class="space-y-2">
        <div class="text-base text-secondary">No filters found for this org.</div>
        <router-link
          :to="{
            name: 'settings-dashboard-create',
            params: { orgId, teamId: settingsTeamId },
          }"
          class="inline-flex items-center justify-center min-h-11 md:min-h-8 text-base text-on-accent bg-accent hover:bg-accent/80 active:bg-accent/70 active:scale-[0.98] px-3 rounded-md transition duration-fast"
        >
          Create filter
        </router-link>
      </div>
    </div>

    <div v-if="sortedFilters.length > 0 && tasks && tasks.length === 0" class="justify-items-center p-4">
      <span class="text-secondary">You have nothing here, go out and enjoy nature.</span>
    </div>
    <div v-else-if="sortedFilters.length > 0" class="pb-16 md:pb-0">
      <GroupedTaskSections :buckets="display.buckets" :root-id-by-task-id="display.rootIdByTaskId" />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { find, get, map } from 'lodash'
import { getUserTimezone } from '@karine/datetime'
import { resolveTaskListPipelineConfig } from '@karine/task-logic/pipeline'
import { displayWebList } from '@karine/task-logic/web-list'
import { resolveFilterId } from '@karine/task-logic/tasks-frame'

import Navbar from '@/components/tasks/Navbar.vue'
import GroupedTaskSections from '@/components/tasks/GroupedTaskSections.vue'
import { useTasksByTeamIds } from '@/hooks/task.hooks'
import { useTeams } from '@/hooks/team.hooks'
import { useDashboards } from '@/hooks/dashboard.hooks'

const route = useRoute()
const router = useRouter()
const { teams } = useTeams()
const orgId = computed(() => route.params.orgId as string)
const { data: dashboards, isLoading: isLoadingFilters } = useDashboards(orgId)

const sortedFilters = computed(() =>
  [...(dashboards.value ?? [])].sort((a, b) => (a._creationTime ?? 0) - (b._creationTime ?? 0)),
)

const routeFilterId = computed(() => {
  const filterId = get(route.query, 'filterId')
  return typeof filterId === 'string' ? filterId : undefined
})
const filterIds = computed(() => map(sortedFilters.value, '_id'))
const selectedFilterId = computed(() => resolveFilterId(routeFilterId.value, filterIds.value))

watch(
  [filterIds, routeFilterId, () => route.name],
  () => {
    if (route.name !== 'dashboard' && route.name !== 'dashboard-edit-task') return
    const nextId = resolveFilterId(routeFilterId.value, filterIds.value)
    if (!nextId || nextId === routeFilterId.value) return
    void router.replace({
      name: route.name,
      params: route.params,
      query: { ...route.query, filterId: nextId },
    })
  },
  { immediate: true },
)

const selectedFilter = computed(() => find(sortedFilters.value, (filter) => filter._id === selectedFilterId.value))
const teamIds = computed(() => selectedFilter.value?.teamIds ?? [])
const { tasks } = useTasksByTeamIds(orgId, teamIds)
const display = computed(() =>
  displayWebList(tasks.value ?? [], resolveTaskListPipelineConfig('allDates'), {
    nowMs: Date.now(),
    timezone: getUserTimezone(),
  }),
)

const settingsTeamId = computed(
  () =>
    (route.params.teamId as string) ||
    teams.value.find((t) => !t.isDeletable)?._id ||
    teams.value.find((t) => !t.isDeletable)?.id ||
    teams.value[0]?._id ||
    teams.value[0]?.id ||
    '',
)
</script>

<style lang="scss" scoped>
.task-section {
  @apply bg-app;

  position: relative;

  & li:hover {
    @apply bg-app;
  }
}
</style>
