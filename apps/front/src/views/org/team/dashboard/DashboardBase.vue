<template>
  <div class="flex h-full min-h-0 flex-col overflow-hidden">
    <div class="relative flex min-h-0 flex-1 overflow-hidden">
      <TaskListColumn :frame="frame">
        <DashboardList />
      </TaskListColumn>
      <TasksRightColumnView
        v-if="frame.column.kind !== 'hidden'"
        :column="frame.column"
        :task="routeTask"
        :task-loading="isLoadingTaskById"
      />
      <router-view />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { get } from 'lodash'
import { resolveTasksFrame } from '@karine/task-logic/tasks-frame'

import DashboardList from '@/components/tasks/DashboardList.vue'
import TaskListColumn from '@/components/tasks/TaskListColumn.vue'
import TasksRightColumnView from '@/components/tasks/TasksRightColumnView.vue'
import { useTaskShellWide } from '@/hooks/useTaskShell'
import { useTaskById } from '@/hooks/task.hooks'

const route = useRoute()
const wide = useTaskShellWide()

const selectedTaskId = computed(() => {
  const taskId = get(route.params, 'taskId')
  return typeof taskId === 'string' && taskId ? taskId : undefined
})
const orgId = computed(() => {
  const id = get(route.params, 'orgId')
  return typeof id === 'string' ? id : undefined
})

const { task: routeTask, isLoadingTaskById } = useTaskById(orgId, selectedTaskId)

const frame = computed(() =>
  resolveTasksFrame({
    taskId: selectedTaskId.value,
    wide: wide.value,
  }),
)
</script>
