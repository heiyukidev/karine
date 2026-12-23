<template>
  <div class="container max-w-none">
    <nav class="flex flex-row items-center border-b border-subtle px-4" style="height: 57px">
      <span class="text-secondary font-medium">New Filter</span>
    </nav>

    <div class="max-w-md px-4 py-8">
      <DashboardForm :orgId="orgId" :submit-fn="handleCreate" @cancel="goBack" />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { notify } from '@/lib/toast'

import DashboardForm from '@/components/dashboards/DashboardForm.vue'
import { useCreateDashboard } from '@/hooks/dashboard.hooks'

const route = useRoute()
const router = useRouter()
const orgId = computed(() => route.params.orgId as string)
const teamId = computed(() => route.params.teamId as string)

const createDashboard = useCreateDashboard()

const handleCreate = async (payload: { name: string; teamIds: string[] }) => {
  await createDashboard({
    name: payload.name,
    orgId: orgId.value,
    teamIds: payload.teamIds,
  })
  notify({ title: 'Filter created', type: 'success' })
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
