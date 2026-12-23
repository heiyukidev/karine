<template>
  <section aria-label="Next up" class="flex w-full items-center gap-1 rounded-lg border border-subtle px-2 py-1">
    <CheckboxRoot
      :model-value="false"
      aria-label="Done"
      class="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center md:min-h-8 md:min-w-8"
      @update:model-value="emit('done')"
    >
      <span
        class="inline-flex h-4 w-4 items-center justify-center rounded-sm border-[1.5px] border-current text-tertiary"
      >
        <CheckboxIndicator>
          <Check :stroke-width="3" class="h-2.5 w-2.5 text-on-accent" />
        </CheckboxIndicator>
      </span>
    </CheckboxRoot>
    <button
      v-if="openable"
      type="button"
      class="min-h-11 min-w-0 flex-1 truncate text-left text-base text-primary hover:underline md:min-h-8"
      :title="title"
      @click="emit('open')"
    >
      {{ title }}
    </button>
    <span v-else class="flex min-h-11 min-w-0 flex-1 items-center md:min-h-8" :title="title">
      <span class="truncate text-base text-primary md:text-sm">{{ title }}</span>
    </span>
    <span v-if="reason" class="shrink-0 pr-2 text-sm text-tertiary">{{ reason }}</span>
  </section>
</template>

<script setup lang="ts">
import { CheckboxIndicator, CheckboxRoot } from 'reka-ui'
import { Check } from 'lucide-vue-next'

/** `openable` false shows the title without opening the Task. */
withDefaults(defineProps<{ title: string; reason: string; openable?: boolean }>(), { openable: true })
const emit = defineEmits<{ open: []; done: [] }>()
</script>
