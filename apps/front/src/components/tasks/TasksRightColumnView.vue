<template>
  <div
    class="flex min-h-0 min-w-0 flex-col overflow-hidden bg-app"
    :class="coversList ? 'absolute inset-0 z-sticky' : 'flex-1 border-l border-subtle'"
  >
    <template v-if="column.kind === 'detail'">
      <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <p v-if="bodyStatus === 'loading'" class="px-6 py-8 text-base text-secondary">Loading task…</p>
        <p v-else-if="bodyStatus === 'missing'" class="px-6 py-8 text-base text-secondary">
          This task is no longer here.
        </p>
        <Edit v-else />
      </div>
    </template>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { detailBodyStatus, type TasksRightColumn } from '@karine/task-logic/tasks-frame'
import Edit from '@/components/tasks/Edit.vue'

const props = defineProps<{
  column: TasksRightColumn
  task: unknown
  taskLoading: boolean
}>()

const bodyStatus = computed(() => detailBodyStatus(props.taskLoading, props.task))

const coversList = computed(() => props.column.kind === 'detail' && props.column.placement === 'cover')
</script>
