<template>
  <AccordionRoot class="flex flex-col pb-8" type="multiple" v-if="buckets.length > 0">
    <ListSection
      v-for="bucket in buckets"
      :key="bucket.key"
      :bucket-key="bucket.key"
      :label="bucket.label"
      :count="bucket.count"
      :nodes="bucket.nodes"
      :open-default="bucket.openDefault"
      :force-open="bucket.key === openBucketKeyForFocus"
    />
  </AccordionRoot>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { compact, find, get, map, some, uniq } from 'lodash'
import { AccordionRoot } from 'reka-ui'
import { occurrenceWriteArgs } from '@karine/types/series'
import type { WebListBucket } from '@karine/task-logic/web-list'

import type { TaskView } from '@/types/Task'
import ListSection from '@/components/tasks/ListSection.vue'

const props = defineProps<{
  buckets: readonly WebListBucket<TaskView>[]
  rootIdByTaskId: ReadonlyMap<string, string>
}>()

const route = useRoute()

const focusedTaskId = computed(() => (route.params.taskId as string | undefined) ?? undefined)

const openBucketKeyForFocus = computed(() => {
  const raw = focusedTaskId.value
  if (!raw) return undefined
  const baseTaskId = get(occurrenceWriteArgs(raw), 'baseTaskId')
  const rootId = find(
    map(uniq(compact([raw, baseTaskId])), (id) => props.rootIdByTaskId.get(id)),
    (id) => id !== undefined,
  )
  if (!rootId) return undefined
  const hit = find(props.buckets, (bucket) => some(bucket.nodes, (node) => node.task.id === rootId))
  if (!hit) return undefined
  if (hit.openDefault) return undefined
  return hit.key
})
</script>
