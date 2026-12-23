<template>
  <nav class="flex flex-col">
    <!-- Status tabs -->
    <div v-if="showStatusTabs" class="flex items-center border-b border-subtle px-1">
      <button
        v-for="s in visibleStatuses"
        :key="s.value"
        :class="[
          'relative min-h-11 md:min-h-8 px-4 py-3 text-base md:text-sm font-medium transition-colors duration-base focus:outline-none',
          currentStatus === s.value ? 'text-primary' : 'text-tertiary hover:text-secondary',
        ]"
        @click="setStatus(s.value)"
      >
        <component :is="s.icon" :size="16" :stroke-width="1.75" class="mr-1.5 inline-block align-[-3px]" />
        <span class="hidden lg:inline">{{ s.label }}</span>
        <div v-if="currentStatus === s.value" class="absolute bottom-0 left-2 right-2 h-0.5 bg-active rounded-full" />
      </button>
    </div>

    <!-- Filter chips row -->
    <div v-if="showFilters" class="flex items-center gap-2 px-3 py-2 flex-wrap">
      <!-- Priority Filter -->
      <PopoverRoot>
        <PopoverTrigger as-child>
          <button :class="['filter-chip', priorities.length > 0 && 'filter-chip--active']">
            <Flag :size="14" :stroke-width="1.75" />
            <span>Priority</span>
            <span v-if="priorities.length > 0" class="filter-badge">
              {{ priorities.length }}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            :side-offset="8"
            side="bottom"
            align="start"
            class="z-dropdown w-56 rounded-lg bg-overlay border shadow-popover outline-none animate-popoverIn"
          >
            <div class="p-2">
              <p class="px-2 py-1.5 text-xs text-tertiary">Priority</p>
              <button
                v-for="p in priorityOptions"
                :key="p.value"
                :class="[
                  'flex items-center gap-2.5 w-full min-h-11 md:min-h-8 px-2 py-2 rounded-md text-base md:text-sm transition-colors cursor-pointer',
                  priorities.includes(p.value)
                    ? 'bg-selected text-primary'
                    : 'text-secondary hover:bg-selected hover:text-primary',
                ]"
                @click="togglePriority(p.value)"
              >
                <span :class="['w-2.5 h-2.5 rounded-full flex-shrink-0', p.dotColor]" />
                <span class="flex-1 text-left">{{ p.value }}</span>
                <Check v-if="priorities.includes(p.value)" :size="14" class="text-accent" />
              </button>
            </div>
            <PopoverArrow class="fill-line" />
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>

      <!-- Tags Filter -->
      <PopoverRoot v-if="filterChrome.showTagFilter">
        <PopoverTrigger as-child>
          <button :class="['filter-chip', (selectedTagIds.length > 0 || noTags) && 'filter-chip--active']">
            <Tags :size="14" :stroke-width="1.75" />
            <span>Tags</span>
            <span v-if="activeTagCount > 0" class="filter-badge">
              {{ activeTagCount }}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            :side-offset="8"
            side="bottom"
            align="start"
            class="z-dropdown w-64 max-h-80 overflow-y-auto rounded-lg bg-overlay border shadow-popover outline-none animate-popoverIn"
          >
            <div class="p-2">
              <p class="px-2 py-1.5 text-xs text-tertiary">Tags</p>

              <!-- No tags toggle -->
              <button
                :class="[
                  'flex items-center gap-2.5 w-full min-h-11 md:min-h-8 px-2 py-2 rounded-md text-base md:text-sm transition-colors cursor-pointer',
                  noTags ? 'bg-selected text-primary' : 'text-secondary hover:bg-selected hover:text-primary',
                ]"
                @click="toggleNoTags()"
              >
                <Ban :size="14" :stroke-width="1.75" class="flex-shrink-0" />
                <span class="flex-1 text-left">No tags</span>
                <Check v-if="noTags" :size="14" class="text-accent" />
              </button>

              <div v-if="!noTags && tags.length > 0" class="my-1 border-t border-subtle" />

              <!-- Tag items -->
              <template v-if="!noTags">
                <button
                  v-for="tag in tags"
                  :key="tag._id"
                  :class="[
                    'flex items-center gap-2.5 w-full min-h-11 md:min-h-8 px-2 py-2 rounded-md text-base md:text-sm transition-colors cursor-pointer',
                    selectedTagIds.includes(tag._id)
                      ? 'bg-selected text-primary'
                      : 'text-secondary hover:bg-selected hover:text-primary',
                  ]"
                  @click="toggleTag(tag._id)"
                >
                  <span class="w-2.5 h-2.5 rounded-full flex-shrink-0" :style="{ backgroundColor: tag.color }" />
                  <span class="flex-1 text-left truncate">{{ tag.title }}</span>
                  <Check v-if="selectedTagIds.includes(tag._id)" :size="14" class="text-accent" />
                </button>
              </template>

              <p v-if="!noTags && tags.length === 0" class="px-2 py-3 text-sm text-tertiary text-center">
                No tags available
              </p>
            </div>
            <PopoverArrow class="fill-line" />
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>

      <!-- Start Date Filter -->
      <PopoverRoot v-if="filterChrome.showDateFilter">
        <PopoverTrigger as-child>
          <button :class="['filter-chip', activeDatePresetKey && 'filter-chip--active']">
            <Calendar :size="14" :stroke-width="1.75" />
            <span>{{ activeDatePreset ? activeDatePreset.label : 'Start date' }}</span>
          </button>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            :side-offset="8"
            side="bottom"
            align="start"
            class="z-dropdown w-52 rounded-lg bg-overlay border shadow-popover outline-none animate-popoverIn"
          >
            <div class="p-2">
              <p class="px-2 py-1.5 text-xs text-tertiary">Start date</p>
              <button
                v-for="preset in datePresets"
                :key="preset.key"
                :class="[
                  'flex items-center gap-2.5 w-full min-h-11 md:min-h-8 px-2 py-2 rounded-md text-base md:text-sm transition-colors cursor-pointer',
                  activeDatePresetKey === preset.key
                    ? 'bg-selected text-primary'
                    : 'text-secondary hover:bg-selected hover:text-primary',
                ]"
                @click="setDatePreset(preset)"
              >
                <component :is="preset.icon" :size="14" :stroke-width="1.75" class="flex-shrink-0" />
                <span class="flex-1 text-left">{{ preset.label }}</span>
                <Check v-if="activeDatePresetKey === preset.key" :size="14" class="text-accent" />
              </button>
            </div>
            <PopoverArrow class="fill-line" />
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>

      <!-- Spacer -->
      <div class="flex-1" />

      <!-- Clear All Filters -->
      <button
        v-if="filterChrome.hasUserFilter"
        class="inline-flex items-center gap-1.5 min-h-11 md:min-h-8 px-3 py-2 rounded-full text-sm font-medium text-tertiary hover:text-danger transition-colors duration-base"
        @click="clearFilters()"
      >
        <X :size="14" />
        <span>Clear all</span>
      </button>
    </div>

    <!-- Active filter chips -->
    <div v-if="showFilters && filterChrome.hasUserFilter" class="flex items-center gap-1.5 px-3 pb-2.5 flex-wrap">
      <!-- Priority chips -->
      <span
        v-for="p in priorities"
        :key="'p-' + p"
        :class="['active-chip', priorityChipClass(p)]"
        @click="togglePriority(p)"
      >
        {{ p }}
        <X :size="12" class="opacity-60" />
      </span>

      <!-- Tag chips -->
      <span
        v-for="tagId in filterChrome.showTagFilter ? selectedTagIds : []"
        :key="'t-' + tagId"
        class="active-chip bg-hover text-secondary hover:bg-active"
        @click="toggleTag(tagId)"
      >
        <span class="w-1.5 h-1.5 rounded-full" :style="{ backgroundColor: getTagColor(tagId) }" />
        {{ getTagTitle(tagId) }}
        <X :size="12" class="opacity-60" />
      </span>

      <!-- No tags chip -->
      <span
        v-if="filterChrome.showTagFilter && noTags"
        class="active-chip bg-hover text-secondary hover:bg-active"
        @click="toggleNoTags()"
      >
        No tags
        <X :size="12" class="opacity-60" />
      </span>

      <!-- Date chip -->
      <span
        v-if="filterChrome.showDateFilter && activeDatePreset"
        class="active-chip bg-accent-subtle text-accent hover:bg-accent/20"
        @click="clearDateFilter()"
      >
        {{ activeDatePreset.label }}
        <X :size="12" class="opacity-60" />
      </span>

      <!-- Status chip: Completed or Archived from the URL on a list that shows active Tasks -->
      <span
        v-if="filterChrome.statusChip"
        class="active-chip bg-hover text-secondary hover:bg-active"
        @click="setStatus(TaskStatus.active)"
      >
        {{ statusLabel(filterChrome.statusChip) }}
        <X :size="12" class="opacity-60" />
      </span>
    </div>
  </nav>
</template>

<script lang="ts" setup>
import { PopoverArrow, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, ref, watchEffect, type Component } from 'vue'
import {
  Archive,
  Ban,
  Calendar,
  CalendarDays,
  CalendarRange,
  Check,
  CheckCheck,
  CircleAlert,
  Flag,
  ListChecks,
  Sun,
  Tags,
  X,
} from 'lucide-vue-next'
import { useRoute } from 'vue-router'

import { Priority, TagStatus, TaskStatus } from '@karine/types'
import type { Tag } from '@/types/Tag'
import { useTasksFilters } from '@/hooks/useTasksFilters'
import { useTags } from '@/hooks/tag.hooks'
import { tasksFilterChrome } from '@/logic/tasksFilterChrome'

const props = withDefaults(
  defineProps<{
    showFilters?: boolean
    showStatusTabs?: boolean
  }>(),
  {
    showFilters: true,
    showStatusTabs: true,
  },
)

const route = useRoute()

const {
  status: currentStatus,
  priorities,
  tagIds: selectedTagIds,
  noTags,
  datePresetKey: activeDatePresetKey,
  preset,
  clearFilters,
} = useTasksFilters()

// ─── Status ──────────────────────────────────────────────
const visibleStatuses = [
  { value: TaskStatus.active, label: 'Active', icon: ListChecks },
  {
    value: TaskStatus.completed,
    label: 'Completed',
    icon: CheckCheck,
  },
  { value: TaskStatus.archived, label: 'Archived', icon: Archive },
]

const setStatus = (status: TaskStatus) => {
  currentStatus.value = status
}

const statusLabel = (status: TaskStatus): string => visibleStatuses.find((s) => s.value === status)?.label ?? status

// ─── Tags data ───────────────────────────────────────────
const isDashboard = computed(() => route.name === 'dashboard' || route.name === 'dashboard-edit-task')

const { data: tagsData } = useTags({
  status: isDashboard.value ? undefined : TagStatus.active,
})

const tags = ref<Tag[]>([])
watchEffect(() => {
  if (tagsData.value) {
    tags.value = tagsData.value
  }
})

// ─── Priority filter ─────────────────────────────────────
const priorityOptions = [
  { value: Priority.High, dotColor: 'bg-priority-high' },
  { value: Priority.Medium, dotColor: 'bg-priority-medium' },
  { value: Priority.Low, dotColor: 'bg-priority-low' },
  { value: Priority.Neutral, dotColor: 'bg-priority-none' },
]

const togglePriority = (value: string) => {
  const idx = priorities.value.indexOf(value)
  if (idx >= 0) {
    priorities.value = priorities.value.filter((v) => v !== value)
  } else {
    priorities.value = [...priorities.value, value]
  }
}

const priorityChipClass = (value: string): string => {
  switch (value) {
    case Priority.High:
      return 'bg-priority-high/15 text-priority-high hover:bg-priority-high/25'
    case Priority.Medium:
      return 'bg-priority-medium/15 text-priority-medium hover:bg-priority-medium/25'
    case Priority.Low:
      return 'bg-priority-low/15 text-priority-low hover:bg-priority-low/25'
    default:
      return 'bg-priority-none/15 text-secondary hover:bg-priority-none/25'
  }
}

// ─── Tags filter ─────────────────────────────────────────
const activeTagCount = computed(() => {
  if (noTags.value) return 1
  return selectedTagIds.value.length
})

const toggleTag = (tagId: string) => {
  const idx = selectedTagIds.value.indexOf(tagId)
  if (idx >= 0) {
    selectedTagIds.value = selectedTagIds.value.filter((id) => id !== tagId)
  } else {
    selectedTagIds.value = [...selectedTagIds.value, tagId]
  }
}

const toggleNoTags = () => {
  noTags.value = !noTags.value
  if (noTags.value) {
    selectedTagIds.value = []
  }
}

const getTagColor = (tagId: string): string => {
  const tag = tags.value.find((t) => t._id === tagId)
  return tag?.color || 'rgb(var(--text-tertiary))'
}

const getTagTitle = (tagId: string): string => {
  const tag = tags.value.find((t) => t._id === tagId)
  return tag?.title || 'Unknown'
}

// ─── Start date filter ─────────────────────────────────────
interface DatePreset {
  key: string
  label: string
  icon: Component
}

const datePresets: DatePreset[] = [
  { key: 'overdue', label: 'Late', icon: CircleAlert },
  { key: 'today', label: 'Today', icon: Sun },
  { key: 'tomorrow', label: 'Tomorrow', icon: CalendarDays },
  { key: 'week', label: 'Next 7 days', icon: CalendarRange },
]

const activeDatePreset = computed(() => {
  if (!activeDatePresetKey.value) return null
  return datePresets.find((p) => p.key === activeDatePresetKey.value) || null
})

const setDatePreset = (preset: DatePreset) => {
  if (activeDatePresetKey.value === preset.key) {
    activeDatePresetKey.value = ''
    return
  }
  activeDatePresetKey.value = preset.key
}

const clearDateFilter = () => {
  activeDatePresetKey.value = ''
}

// ─── Computed ────────────────────────────────────────────
const filterChrome = computed(() =>
  tasksFilterChrome(
    {
      priorities: priorities.value,
      tagIds: selectedTagIds.value,
      noTags: noTags.value,
      datePresetKey: activeDatePresetKey.value,
      status: currentStatus.value,
    },
    preset.value,
  ),
)

const showFilters = computed(() => props.showFilters)
const showStatusTabs = computed(() => props.showStatusTabs)
</script>

<style lang="scss" scoped>
/* ── Filter chip (trigger buttons) ── */
.filter-chip {
  @apply inline-flex items-center gap-1.5 min-h-11 md:min-h-8 px-3 py-2
    rounded-full text-sm font-medium
    transition-colors duration-base
    border cursor-pointer
    bg-transparent border-line
    text-secondary hover:text-primary hover:bg-hover;
}

.filter-chip--active {
  @apply bg-accent-subtle border-accent/30 text-accent;
}

/* ── Filter badge (count pill) ── */
.filter-badge {
  @apply inline-flex items-center justify-center
    w-4 h-4 rounded-full
    bg-accent text-on-accent
    text-xs font-semibold leading-none;
}

/* ── Active filter chips (dismissible badges) ── */
.active-chip {
  @apply inline-flex items-center gap-1
    min-h-11 md:min-h-8 px-3 py-2 rounded-full
    text-xs font-medium
    cursor-pointer transition-colors;
}
</style>
