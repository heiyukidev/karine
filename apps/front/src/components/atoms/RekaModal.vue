<script setup lang="ts">
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from 'reka-ui'
import { X } from 'lucide-vue-next'
import ButtonIcon from './ButtonIcon.vue'

const isOpen = defineModel('isOpen', {
  default: false,
})
</script>

<template>
  <DialogRoot v-model:open="isOpen">
    <DialogTrigger v-if="$slots.trigger" as-child>
      <slot name="trigger" />
    </DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="bg-scrim/40 data-[state=open]:animate-overlayShow fixed inset-0 z-modal" />
      <DialogContent
        class="data-[state=open]:animate-contentShow fixed top-[50%] left-[50%] translate-x-[-50%] translate-y-[-50%] rounded-lg border bg-overlay p-6 shadow-popover z-modal"
      >
        <DialogTitle class="text-primary m-0 text-base font-semibold">
          <slot name="title" />
        </DialogTitle>
        <DialogDescription class="mt-2 mb-4 text-base md:text-sm leading-normal text-secondary">
          <slot name="description" />
        </DialogDescription>
        <slot name="content" />
        <DialogClose as-child>
          <ButtonIcon
            ariaLabel="Close"
            :icon="X"
            iconButtonClass="absolute top-[10px] right-[10px] text-secondary hover:bg-selected h-11 w-11 md:h-8 md:w-8 appearance-none rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
        </DialogClose>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
