<template>
  <div :class="columnClass">
    <slot />
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { get } from 'lodash'
import type { TasksFrame } from '@karine/task-logic/tasks-frame'
import { useTaskShellWide } from '@/hooks/useTaskShell'
import { listColumnWidth } from '@/logic/taskShell'

const LIST_COLUMN_CLASS = {
  fill: 'min-w-0 flex-1 overflow-y-auto',
  content: 'w-[28rem] shrink-0 overflow-y-auto',
} as const

const props = defineProps<{
  frame: TasksFrame
}>()

const wide = useTaskShellWide()

const columnClass = computed(() => get(LIST_COLUMN_CLASS, listColumnWidth({ wide: wide.value, frame: props.frame })))
</script>
