import { computed } from 'vue'
import { useRouteQuery } from '@vueuse/router'
import { useRoute } from 'vue-router'
import { TaskStatus } from '@karine/types'
import { parseTaskStatus } from '@karine/types'
import { routeFilterPreset } from '@/logic/tasksFilterChrome'
import { useLocalDay } from '@/hooks/useLocalDay'

export function useTasksFilters() {
  const route = useRoute()
  const localDay = useLocalDay()

  // ─── Raw URL query params ────────────────────────────────
  const titleQuery = useRouteQuery<string>('title', '')
  const statusQuery = useRouteQuery<string>('status', TaskStatus.active)
  const prioritiesQuery = useRouteQuery<string>('priorities', '')
  const tagIdsQuery = useRouteQuery<string>('tags', '')
  const noTagsQuery = useRouteQuery<string>('noTags', '')
  const datePresetQuery = useRouteQuery<string>('date', '')

  const preset = computed(() => routeFilterPreset(String(route.name ?? ''), route.params.tagId as string | undefined))
  const routeStatus = computed(() => preset.value.status)
  const routeDatePreset = computed(() => preset.value.datePresetKey ?? '')
  const routeTagIds = computed(() => preset.value.tagIds ?? [])

  // ─── Typed computed wrappers ─────────────────────────────
  const title = computed({
    get: () => titleQuery.value,
    set: (val: string) => {
      titleQuery.value = val
    },
  })

  const status = computed({
    get: () => routeStatus.value ?? parseTaskStatus(statusQuery.value),
    set: (val: TaskStatus) => {
      if (routeStatus.value) return
      statusQuery.value = val
    },
  })

  const priorities = computed({
    get: () => (prioritiesQuery.value ? prioritiesQuery.value.split(',') : []),
    set: (val: string[]) => {
      prioritiesQuery.value = val.join(',')
    },
  })

  const tagIds = computed({
    get: () => {
      if (routeTagIds.value.length > 0) return routeTagIds.value
      return tagIdsQuery.value ? tagIdsQuery.value.split(',') : []
    },
    set: (val: string[]) => {
      if (routeTagIds.value.length > 0) return
      tagIdsQuery.value = val.join(',')
    },
  })

  const noTags = computed({
    get: () => noTagsQuery.value === 'true',
    set: (val: boolean) => {
      noTagsQuery.value = val ? 'true' : ''
    },
  })

  const datePresetKey = computed({
    get: () => routeDatePreset.value || datePresetQuery.value || '',
    set: (val: string) => {
      if (routeDatePreset.value) return
      datePresetQuery.value = val
    },
  })

  // ─── Date range resolved from preset key ─────────────────
  const dateRange = computed(() => {
    const key = datePresetKey.value
    if (!key) return { afterDueDate: undefined, beforeDueDate: undefined }

    const bounds = localDay.value

    switch (key) {
      case 'overdue':
        return { afterDueDate: undefined, beforeDueDate: bounds.todayStartMs }
      case 'today':
        return { afterDueDate: bounds.todayStartMs, beforeDueDate: bounds.tomorrowStartMs }
      case 'tomorrow':
        return { afterDueDate: bounds.tomorrowStartMs, beforeDueDate: bounds.dayAfterTomorrowStartMs }
      case 'week':
        return { afterDueDate: bounds.tomorrowStartMs, beforeDueDate: bounds.next7DaysEndMs }
      default:
        return { afterDueDate: undefined, beforeDueDate: undefined }
    }
  })

  // ─── Flat params for API calls ────────────────────────────
  const apiParams = computed(() => ({
    title: title.value || undefined,
    status: routeStatus.value ?? status.value,
    priorities: priorities.value.length ? priorities.value : undefined,
    tagIds:
      noTags.value || routeTagIds.value.length > 0
        ? routeTagIds.value.length > 0
          ? routeTagIds.value
          : []
        : tagIds.value.length
          ? tagIds.value
          : undefined,
    noTags: noTags.value || undefined,
    afterDueDate: dateRange.value.afterDueDate,
    beforeDueDate: dateRange.value.beforeDueDate,
  }))

  // ─── Actions ──────────────────────────────────────────────
  /** Clears what the user set; a route's own preset stays, since its setters ignore writes. */
  const clearFilters = () => {
    priorities.value = []
    tagIds.value = []
    noTags.value = false
    datePresetKey.value = ''
    status.value = TaskStatus.active
  }

  return {
    title,
    status,
    priorities,
    tagIds,
    noTags,
    datePresetKey,
    dateRange,
    apiParams,
    preset,
    clearFilters,
  }
}
