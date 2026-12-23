<template>
  <TaskComponent :task="task" :nested="nested" :depth="depth" />
  <ListElement
    v-for="child in children"
    :key="`${child.task.id}:${child.task.dueTime ?? 'nodeadline'}`"
    :task="child.task"
    :children="child.children"
    :nested="true"
    :depth="depth + 1"
  />
</template>

<script lang="ts" setup>
import type { WebListNode } from '@karine/task-logic/web-list'
import type { TaskView } from '@/types/Task'
import TaskComponent from './TaskComponent.vue'

withDefaults(
  defineProps<{
    task: TaskView
    children?: readonly WebListNode<TaskView>[]
    nested?: boolean
    depth?: number
  }>(),
  {
    children: () => [],
    nested: false,
    depth: 0,
  },
)
</script>
