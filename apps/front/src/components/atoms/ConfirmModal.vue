<script setup lang="ts">
import {
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'
import { controlHeightClass } from '@/components/forms/input-classes'
import { useConfirmDialog } from '@/composables/useConfirmDialog'

const { isOpen, title, body, destructive, confirm, cancel, preventDismiss } = useConfirmDialog()
</script>

<template>
  <AlertDialogRoot :open="isOpen">
    <AlertDialogPortal>
      <AlertDialogOverlay class="bg-scrim/40 data-[state=open]:animate-overlayShow fixed inset-0 z-confirm" />
      <AlertDialogContent
        class="data-[state=open]:animate-contentShow fixed top-[50%] left-[50%] z-confirm w-[min(calc(100vw-2rem),24rem)] translate-x-[-50%] translate-y-[-50%] rounded-lg border bg-overlay p-5 shadow-popover focus:outline-none"
        @escape-key-down="preventDismiss"
        @pointer-down-outside="preventDismiss"
      >
        <AlertDialogTitle class="m-0 text-base font-semibold text-primary">
          {{ title }}
        </AlertDialogTitle>
        <AlertDialogDescription class="mt-2 text-base md:text-sm leading-relaxed text-secondary">
          {{ body }}
        </AlertDialogDescription>
        <div class="mt-6 flex justify-end gap-2">
          <button
            type="button"
            :class="[
              controlHeightClass,
              'px-4 rounded-md border text-base md:text-sm text-primary hover:bg-selected focus-visible:ring-2 focus-visible:ring-focus/60',
            ]"
            @click="cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            :class="[
              controlHeightClass,
              'px-4 rounded-md text-base md:text-sm font-medium text-on-accent focus-visible:ring-2 focus-visible:ring-focus/60',
              destructive ? 'bg-danger hover:bg-danger/90' : 'bg-accent hover:bg-accent-hover',
            ]"
            @click="confirm"
          >
            Confirm
          </button>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>
