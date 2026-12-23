<template>
  <div class="container max-w-none">
    <nav class="flex flex-row items-center justify-between border-b border-subtle px-4" style="height: 57px">
      <span class="text-secondary font-medium">Filters</span>
      <router-link
        :to="{ name: 'settings-dashboard-create', params: { orgId, teamId } }"
        class="inline-flex items-center justify-center min-h-11 md:min-h-8 text-base md:text-sm text-on-accent bg-accent hover:bg-accent-hover px-3 rounded-md transition duration-fast"
      >
        <Plus :size="14" class="mr-1" /> New
      </router-link>
    </nav>

    <div v-if="isLoading" class="flex justify-center py-12">
      <LoaderCircle :size="20" class="animate-spin text-tertiary" />
    </div>

    <div v-else-if="sortedFilters.length === 0" class="grid justify-items-center pt-12">
      <span class="text-secondary mt-4">No filters yet. Create one!</span>
    </div>

    <div v-else class="px-4 py-6 grid gap-3">
      <div
        v-for="(filter, index) in sortedFilters"
        :key="filter._id"
        class="rounded-lg border border-subtle p-4 flex items-start justify-between"
      >
        <div class="flex flex-col gap-1">
          <div class="flex items-center gap-2">
            <h2 class="text-base md:text-sm font-medium text-primary">
              {{ filter.name }}
            </h2>
            <span v-if="index === 0" class="text-xs text-tertiary bg-hover rounded-sm px-1.5 py-0.5"> Default </span>
          </div>
          <span class="text-tertiary text-xs">
            {{ filter.teamIds.length }} team{{ filter.teamIds.length !== 1 ? 's' : '' }}
          </span>
        </div>

        <div class="flex items-center gap-2">
          <router-link
            :to="{
              name: 'settings-dashboard-edit',
              params: {
                orgId,
                teamId,
                dashboardId: filter._id,
              },
            }"
            class="inline-flex items-center justify-center min-h-11 min-w-11 text-secondary hover:text-primary active:text-primary active:scale-95 text-base rounded-sm transition duration-fast"
          >
            <Pencil :size="16" :stroke-width="1.75" />
          </router-link>
          <button
            type="button"
            class="inline-flex items-center justify-center min-h-11 min-w-11 text-secondary hover:text-danger active:text-danger active:scale-95 text-base rounded-sm transition duration-fast"
            @click="handleDelete(filter._id)"
          >
            <Trash2 :size="16" :stroke-width="1.75" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { LoaderCircle, Pencil, Plus, Trash2 } from 'lucide-vue-next'
import { useRoute } from 'vue-router'
import { notify } from '@/lib/toast'

import { useDashboards, useDeleteDashboard } from '@/hooks/dashboard.hooks'

const route = useRoute()
const orgId = computed(() => route.params.orgId as string)
const teamId = computed(() => route.params.teamId as string)

const { data: dashboards, isLoading } = useDashboards(orgId)

const sortedFilters = computed(() => {
  if (!dashboards.value || dashboards.value.length === 0) return []

  return [...dashboards.value].sort((a, b) => (a._creationTime ?? 0) - (b._creationTime ?? 0))
})

const deleteDashboard = useDeleteDashboard()

const handleDelete = async (id: string) => {
  try {
    await deleteDashboard(id, orgId.value)
    notify({ title: 'Filter deleted', type: 'success' })
  } catch (error: unknown) {
    notify({
      title: 'Error',
      text: error instanceof Error ? error.message : 'Failed to delete filter',
      type: 'error',
    })
  }
}
</script>
