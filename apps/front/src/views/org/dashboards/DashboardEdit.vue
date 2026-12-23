<template>
  <div class="container max-w-none">
    <nav class="flex flex-row items-center border-b border-subtle px-4" style="height: 57px">
      <span class="text-secondary font-medium">Edit Filter</span>
    </nav>

    <div v-if="isLoading" class="flex justify-center py-12">
      <LoaderCircle :size="20" class="animate-spin text-tertiary" />
    </div>

    <div v-else-if="!dashboard" class="px-4 py-12 text-center">
      <span class="text-secondary">Filter not found.</span>
    </div>

    <div v-else class="max-w-md px-4 py-8">
      <DashboardForm :orgId="orgId" :dashboard="dashboard" :submit-fn="handleUpdate" @cancel="goBack" />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { LoaderCircle } from 'lucide-vue-next'
import { useRoute, useRouter } from 'vue-router'
import { notify } from '@/lib/toast'

import DashboardForm from '@/components/dashboards/DashboardForm.vue'
import { useDashboard, useUpdateDashboard } from '@/hooks/dashboard.hooks'

const route = useRoute()
const router = useRouter()
const orgId = computed(() => route.params.orgId as string)
const teamId = computed(() => route.params.teamId as string)
const dashboardId = computed(() => route.params.dashboardId as string)

const { data: dashboard, isLoading } = useDashboard(dashboardId)

const updateDashboard = useUpdateDashboard()

const handleUpdate = async (payload: { name: string; teamIds: string[] }) => {
  await updateDashboard(dashboardId.value, {
    name: payload.name,
    teamIds: payload.teamIds,
  })
  notify({ title: 'Filter updated', type: 'success' })
  router.push({
    name: 'settings-dashboards',
    params: { orgId: orgId.value, teamId: teamId.value },
  })
}

const goBack = () => {
  router.push({
    name: 'settings-dashboards',
    params: { orgId: orgId.value, teamId: teamId.value },
  })
}
</script>
