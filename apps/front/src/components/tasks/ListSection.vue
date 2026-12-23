<template>
  <AccordionItem v-slot="{ open }" :value="bucketKey" class="overflow-hidden">
    <AccordionHeader class="m-0">
      <AccordionTrigger
        class="flex w-full min-h-11 md:min-h-9 cursor-pointer items-center gap-1.5 rounded-md border-0 bg-transparent px-2 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-focus/60"
      >
        <ChevronRight
          :size="14"
          :stroke-width="1.75"
          :class="['shrink-0 text-tertiary transition-transform duration-base', open ? 'rotate-90' : '']"
        />
        <div class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span class="shrink-0 text-sm font-semibold text-primary">{{ label }}</span>
          <span class="text-xs tabular-nums text-tertiary">{{ count }}</span>
        </div>
      </AccordionTrigger>
    </AccordionHeader>
    <AccordionContent class="data-[state=open]:animate-slideDown data-[state=closed]:animate-slideUp overflow-hidden">
      <ListElement
        v-for="node in nodes"
        :key="`${node.task.id}:${node.task.dueTime ?? 'nodeadline'}`"
        :task="node.task"
        :children="node.children"
      />
    </AccordionContent>
  </AccordionItem>
</template>

<script lang="ts" setup>
import { onBeforeMount, watch } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import type { WebListNode } from '@karine/task-logic/web-list'
import type { TaskView } from '@/types/Task'
import ListElement from '@/components/tasks/ListElement.vue'
import { AccordionContent, AccordionHeader, AccordionItem, AccordionTrigger, injectAccordionRootContext } from 'reka-ui'

const props = defineProps<{
  bucketKey: string
  nodes: readonly WebListNode<TaskView>[]
  label: string
  count: number
  openDefault?: boolean
  forceOpen?: boolean
}>()

const accordion = injectAccordionRootContext()

function sectionIsOpen() {
  const model = accordion.modelValue.value
  return Array.isArray(model) ? model.includes(props.bucketKey) : model === props.bucketKey
}

function ensureSectionOpen() {
  // AccordionTrigger sets aria-expanded from this model, so the default open state has to land here.
  if (!sectionIsOpen()) accordion.changeModelValue(props.bucketKey)
}

onBeforeMount(() => {
  if (props.openDefault || props.forceOpen) ensureSectionOpen()
})

watch(
  () => props.forceOpen,
  (forced) => {
    if (forced) ensureSectionOpen()
  },
)
</script>
