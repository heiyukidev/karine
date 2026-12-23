<template>
  <div class="pb-20">
    <nav class="flex flex-row items-center justify-between border-b border-subtle px-4" style="height: 57px">
      <span class="text-secondary font-medium">Filters</span>
      <DashboardForm :orgId="orgId" v-model:isOpen="isCreateOpen" :submit-fn="handleCreate">
        <template #trigger>
          <button
            class="inline-flex items-center justify-center min-h-11 md:min-h-8 text-base text-on-accent bg-accent hover:bg-accent/80 active:bg-accent/70 active:scale-[0.98] px-3 rounded-md transition duration-fast"
          >
            <Plus :size="14" class="mr-1" /> New
          </button>
        </template>
      </DashboardForm>
    </nav>

    <div v-if="isLoading" class="flex justify-center py-12">
      <LoaderCircle :size="20" class="animate-spin text-tertiary" />
    </div>

    <div v-else-if="!dashboards || dashboards.length === 0" class="grid justify-items-center pt-12">
      <span class="text-secondary mt-4">No filters yet. Create one!</span>
    </div>

    <div v-else>
      <div
        v-for="d in dashboards"
        :key="d._id"
        class="flex items-center justify-between px-4 py-3 border-b border-subtle hover:bg-hover transition-colors group"
      >
        <div class="flex flex-col gap-0.5">
          <span class="text-primary text-base md:text-sm">{{ d.name }}</span>
          <span class="text-tertiary text-xs">
            {{ d.teamIds.length }} team{{ d.teamIds.length !== 1 ? 's' : '' }}
          </span>
        </div>

        <div class="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
          <ButtonIcon
            ariaLabel="Edit filter"
            :icon="Pencil"
            iconButtonClass="text-secondary hover:text-primary active:text-primary active:scale-95 text-base transition duration-fast"
            @click="startEdit(d)"
          />
          <ButtonIcon
            ariaLabel="Delete filter"
            :icon="Trash2"
            iconButtonClass="text-secondary hover:text-danger active:text-danger active:scale-95 text-base transition duration-fast"
            @click="handleDelete(d._id)"
          />
        </div>
      </div>
    </div>

    <DashboardForm :orgId="orgId" :dashboard="editingDashboard" v-model:isOpen="isEditOpen" :submit-fn="handleUpdate">
      <template #trigger>
        <span />
      </template>
    </DashboardForm>
  </div>
</template>

<script lang="ts" setup>
import { ref, computed } from 'vue'
import { useRoute } from 'vue-router'
import { notify } from '@/lib/toast'

import DashboardForm from '@/components/dashboards/DashboardForm.vue'
import { LoaderCircle, Pencil, Plus, Trash2 } from 'lucide-vue-next'
import ButtonIcon from '@/components/atoms/ButtonIcon.vue'
import { useDashboards, useCreateDashboard, useUpdateDashboard, useDeleteDashboard } from '@/hooks/dashboard.hooks'
import type { Dashboard } from '@/types/Dashboard'

const route = useRoute()
const orgId = computed(() => route.params.orgId as string)

const { data: dashboards, isLoading } = useDashboards(orgId)

const createDashboard = useCreateDashboard()
const updateDashboard = useUpdateDashboard()
const deleteDashboard = useDeleteDashboard()

const isCreateOpen = ref(false)
const isEditOpen = ref(false)
const editingDashboard = ref<Dashboard | undefined>(undefined)

const handleCreate = async (payload: { name: string; teamIds: string[] }) => {
  await createDashboard({
    name: payload.name,
    orgId: orgId.value,
    teamIds: payload.teamIds,
  })
  notify({ title: 'Filter created', type: 'success' })
}

const startEdit = (d: Dashboard) => {
  editingDashboard.value = { ...d }
  isEditOpen.value = true
}

const handleUpdate = async (payload: { name: string; teamIds: string[] }) => {
  if (!editingDashboard.value) return

  await updateDashboard(editingDashboard.value._id, {
    name: payload.name,
    teamIds: payload.teamIds,
  })
  notify({ title: 'Filter updated', type: 'success' })
  editingDashboard.value = undefined
}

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
