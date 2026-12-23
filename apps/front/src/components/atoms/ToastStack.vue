<script setup lang="ts">
import { CircleAlert, CircleCheck, X } from 'lucide-vue-next'
import { ToastAction, ToastClose, ToastDescription, ToastRoot, ToastTitle, useToastManager } from 'reka-ui'
import { computed } from 'vue'
import { toastManager, type ToastData } from '@/lib/toast'

/** Reka keeps a closed toast in this list until its exit animation ends. */
const { toasts } = useToastManager<ToastData>()
// Reka lists the newest first but decks cards in the order they mount, so toasts added together mount oldest first.
const oldestFirst = computed(() => [...toasts.value].reverse())

const toastRole = (toast: { type?: string }) => (toast.type === 'foreground' ? 'alert' : 'status')

const openFrom = (id: string, open: () => void) => {
  open()
  toastManager.close(id)
}
</script>

<template>
  <ToastRoot
    v-for="toast in oldestFirst"
    :key="toast.id"
    :toast="toast"
    data-toast
    class="toast-deck-card group flex items-start gap-3 rounded-lg border bg-overlay p-3 text-primary shadow-popover focus-visible:ring-2 focus-visible:ring-focus/60 data-[state=open]:animate-toastIn data-[state=closed]:animate-toastOut data-[swipe=move]:translate-x-[var(--reka-toast-swipe-move-x)] data-[swipe=cancel]:translate-x-0 data-[swipe=cancel]:transition-transform data-[swipe=end]:animate-toastSwipeOut"
  >
    <CircleAlert
      v-if="toast.status === 'error'"
      class="mt-0.5 size-4 shrink-0 text-danger"
      :stroke-width="1.75"
      aria-hidden="true"
    />
    <CircleCheck
      v-else-if="toast.status === 'success'"
      class="mt-0.5 size-4 shrink-0 text-success"
      :stroke-width="1.75"
      aria-hidden="true"
    />
    <!-- Reka 2.11 renders its own announcement aria-hidden, so the text carries the live role. -->
    <div class="min-w-0 flex-1" :role="toastRole(toast)">
      <component
        :is="toast.data?.open ? 'button' : 'div'"
        :type="toast.data?.open ? 'button' : undefined"
        data-toast-body
        class="block w-full rounded-sm text-left focus-visible:ring-2 focus-visible:ring-focus/60"
        :class="toast.data?.open && 'cursor-pointer active:opacity-70'"
        @click="toast.data?.open && openFrom(toast.id, toast.data.open)"
      >
        <ToastTitle v-if="toast.title" as="span" class="block text-base md:text-sm font-medium">
          {{ toast.title }}
        </ToastTitle>
        <ToastDescription
          v-if="toast.description"
          as="span"
          :class="['block break-words text-base md:text-sm', toast.title ? 'mt-0.5 text-secondary' : 'text-primary']"
        >
          {{ toast.description }}
        </ToastDescription>
      </component>
    </div>
    <ToastAction
      v-for="action in toast.data?.actions"
      :key="action.label"
      :alt-text="action.label"
      data-toast-action
      class="-my-2 flex min-h-11 shrink-0 items-center rounded-md px-2 text-base font-medium text-accent hover:bg-hover active:bg-active focus-visible:ring-2 focus-visible:ring-focus/60 md:min-h-8 md:text-sm"
      @click="action.run()"
    >
      {{ action.label }}
    </ToastAction>
    <ToastClose
      aria-label="Dismiss"
      class="-my-2 -mr-2 flex min-h-11 min-w-11 md:min-h-8 md:min-w-8 shrink-0 items-center justify-center rounded-md text-secondary hover:bg-hover hover:text-primary active:bg-active focus-visible:ring-2 focus-visible:ring-focus/60"
    >
      <X class="size-4" :stroke-width="1.75" aria-hidden="true" />
    </ToastClose>
  </ToastRoot>
</template>

<!--
  The deck (Web GLOSSARY § Toast): the newest in front, older ones tucked behind it at the front one's height, and
  the deck fans out while hovered or focused. Reka sets each card's place in the deck as CSS variables and marks
  cards past the third `data-limited` (and inert). The deck moves cards with `translate` and `scale`, so it
  composes with the enter, exit and swipe animations, which use `transform`.
-->
<style>
.toast-deck-card {
  position: absolute;
  inset-inline: 0;
  bottom: 0;
  z-index: calc(100 - var(--reka-toast-index));
  height: var(--reka-toast-frontmost-height, auto);
  overflow: hidden;
  translate: 0 calc(var(--reka-toast-index) * -0.625rem);
  scale: calc(1 - var(--reka-toast-index) * 0.05);
  transition:
    translate 200ms cubic-bezier(0.16, 1, 0.3, 1),
    scale 200ms cubic-bezier(0.16, 1, 0.3, 1),
    height 200ms cubic-bezier(0.16, 1, 0.3, 1),
    opacity 200ms;
}
.toast-deck-card:not([data-expanded]) > * {
  opacity: calc(1 - min(var(--reka-toast-index), 1));
}
.toast-deck-card[data-expanded] {
  height: var(--reka-toast-height, auto);
  overflow: visible;
  translate: 0 calc(-1 * (var(--reka-toast-offset-y) + var(--reka-toast-index) * 0.5rem));
  scale: 1;
}
/* Fills the gap under each fanned-out card, so moving between cards keeps the deck open. */
.toast-deck-card[data-expanded]::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 100%;
  height: 0.5rem;
}
.toast-deck-card[data-limited] {
  opacity: 0;
  pointer-events: none;
}
@media (prefers-reduced-motion: reduce) {
  .toast-deck-card {
    transition: none;
  }
}
</style>
