<template>
  <div
    class="nav-row"
    :class="[
      navItemClass(selected, false, 'grid'),
      enabled ? '' : 'opacity-50 cursor-not-allowed',
      showDigits ? 'nav-row--digits' : '',
    ]"
    :data-face="face"
  >
    <button
      type="button"
      class="nav-row__hit"
      :disabled="!enabled"
      :aria-current="selected ? 'page' : undefined"
      @click="emit('activate')"
    >
      <span class="nav-row__main">
        <span class="nav-row__leading">
          <slot name="leading" />
        </span>
        <span class="nav-row__label">
          <slot />
        </span>
      </span>
      <span v-if="showDigits" class="nav-row__count text-xs text-tertiary tabular-nums">{{ digits }}</span>
    </button>

    <span v-if="mountMenu" class="nav-trailing" :class="`nav-trailing--${face}`">
      <DropdownMenuRoot>
        <DropdownMenuTrigger as-child>
          <button
            type="button"
            class="nav-trailing__trigger flex items-center justify-center min-h-11 min-w-11 md:min-h-7 md:min-w-7 rounded-sm text-tertiary transition-colors duration-fast hover:text-primary hover:bg-hover active:bg-active"
            :aria-label="menuLabel"
            @click.stop
          >
            <Ellipsis :size="16" :stroke-width="1.75" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent
            class="z-dropdown min-w-[160px] rounded-md border bg-overlay p-1 shadow-popover"
            :side-offset="6"
            align="end"
          >
            <slot name="menu" />
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </span>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { Ellipsis } from 'lucide-vue-next'
import { navItemClass, type NavTrailing } from './navTrailing'

const props = defineProps<{
  trailing: NavTrailing | null
  selected: boolean
  enabled: boolean
  menuLabel: string
}>()

const emit = defineEmits<{
  activate: []
}>()

const face = computed(() => props.trailing?.kind ?? 'none')

const digits = computed(() => {
  const trailing = props.trailing
  if (!trailing || trailing.kind === 'menu') return 0
  return trailing.count
})

const showDigits = computed(() => digits.value > 0)
const mountMenu = computed(() => face.value === 'swap' || face.value === 'menu')
</script>

<style scoped>
.nav-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: stretch;
  column-gap: 0;
}

.nav-row__hit {
  grid-column: 1 / -1;
  grid-row: 1;
  display: grid;
  grid-template-columns: subgrid;
  align-items: center;
  min-width: 0;
  /* The row owns px-3 py-1.5. Negative margin pulls this control over that padding. Subgrid tracks stay on the row's content box, so the digits do not pick up a second inset. */
  margin: -0.375rem -0.75rem;
  padding: 0.375rem 0.75rem;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: inherit;
}

.nav-row__hit:focus {
  outline: none;
}

.nav-row__main {
  grid-column: 1;
  display: flex;
  align-items: center;
  gap: 0.625rem;
  min-width: 0;
}

.nav-row--digits .nav-row__main {
  margin-inline-end: 0.625rem;
}

.nav-row__leading {
  display: flex;
  flex-shrink: 0;
  align-items: center;
}

.nav-row__label {
  min-width: 0;
  flex: 1;
  overflow: hidden;
}

.nav-row__label :slotted(*) {
  display: block;
}

.nav-row__count {
  grid-column: 2;
  justify-self: end;
  align-self: center;
}

.nav-trailing {
  grid-column: 2;
  grid-row: 1;
  position: relative;
  align-self: stretch;
  justify-self: stretch;
  z-index: 1;
  pointer-events: none;
}

.nav-trailing__trigger {
  position: absolute;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  padding: 0;
  border: 0;
  background-color: transparent;
  cursor: pointer;
}

.nav-trailing__trigger:focus {
  outline: none;
}

/* pointer-events: none has to sit on the trigger. A child keeps pointer-events: auto even when its parent is none, and that child would take the click. */
@media (hover: hover) and (pointer: fine) {
  .nav-trailing__trigger {
    opacity: 0;
    pointer-events: none;
  }

  .nav-row[data-face='swap']:hover .nav-row__count,
  .nav-row[data-face='swap']:focus-within .nav-row__count,
  .nav-row[data-face='swap']:has(.nav-trailing__trigger[data-state='open']) .nav-row__count {
    opacity: 0;
  }

  .nav-row:hover .nav-trailing--swap .nav-trailing__trigger,
  .nav-row:focus-within .nav-trailing--swap .nav-trailing__trigger,
  .nav-trailing--swap .nav-trailing__trigger[data-state='open'],
  .nav-row:hover .nav-trailing--menu .nav-trailing__trigger,
  .nav-row:focus-within .nav-trailing--menu .nav-trailing__trigger,
  .nav-trailing--menu .nav-trailing__trigger[data-state='open'] {
    opacity: 1;
    pointer-events: auto;
  }
}

@media (hover: none), (pointer: coarse) {
  .nav-row[data-face='swap'] .nav-row__count {
    opacity: 0;
  }

  .nav-trailing--swap .nav-trailing__trigger,
  .nav-trailing--menu .nav-trailing__trigger {
    opacity: 1;
    pointer-events: auto;
  }
}
</style>
