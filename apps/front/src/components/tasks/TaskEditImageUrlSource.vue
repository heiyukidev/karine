<script setup lang="ts">
import { onUnmounted, watch } from 'vue'
import { useGetImageUrl } from '@/hooks/task.hooks'
import type { TaskEditImageRegistryEntry } from '@/logic/taskEditImageViewer'

const props = defineProps<{
  storageId: string
  taskId: string
  order: number
  label: string
  canExport: boolean
}>()

const emit = defineEmits<{
  register: [storageId: string, entry: TaskEditImageRegistryEntry | null]
}>()

const imageUrl = useGetImageUrl(
  () => props.storageId,
  () => props.taskId,
)

const syncRegistry = () => {
  if (!imageUrl.value) {
    emit('register', props.storageId, null)
    return
  }
  emit('register', props.storageId, {
    url: imageUrl.value,
    label: props.label,
    order: props.order,
    canExport: props.canExport,
  })
}

watch([imageUrl, () => props.order, () => props.label, () => props.canExport], syncRegistry, { immediate: true })

onUnmounted(() => {
  emit('register', props.storageId, null)
})
</script>

<template>
  <span class="sr-only" aria-hidden="true" />
</template>
