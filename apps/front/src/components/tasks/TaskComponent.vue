<template>
  <div
    ref="rowEl"
    :data-task-row="task._id"
    :class="[
      'box-border flex w-full cursor-pointer items-center overflow-hidden rounded-md pl-1 pr-3 transition-colors duration-fast',
      nested ? 'min-h-11 md:min-h-8' : 'min-h-11 md:min-h-9',
      isSelected ? 'bg-active' : 'hover:bg-hover',
      isKeyboardFocused && !isSelected ? 'ring-1 ring-inset ring-focus/60' : '',
    ]"
    :style="depthPaddingStyle"
    @click="onRowClick"
  >
    <CheckboxRoot
      v-if="isTaskOwner && (task.status === TaskStatus.completed || task.status === TaskStatus.active)"
      :model-value="task.status === TaskStatus.completed"
      :aria-label="`${task.status === TaskStatus.completed ? 'Mark task as active' : 'Mark task as completed'}${priorityA11ySuffix}`"
      :title="isNotOpenYet ? FUTURE_SLOT_NOTICE : undefined"
      class="inline-flex min-h-11 min-w-11 items-center justify-center md:min-h-8 md:min-w-8"
      :class="isNotOpenYet ? 'opacity-40' : ''"
      @update:model-value="onCompleteModelValue"
      @click.stop
    >
      <!-- The row opens on click. Stop here so the check does not open it. -->
      <span
        class="inline-flex h-4 w-4 items-center justify-center rounded-sm border-[1.5px] border-current"
        :class="
          task.status === TaskStatus.completed
            ? 'bg-current text-tertiary'
            : ['bg-transparent', getPriorityTextClass(task.priority)]
        "
      >
        <CheckboxIndicator>
          <Check :stroke-width="3" class="h-2.5 w-2.5 text-on-accent" />
        </CheckboxIndicator>
      </span>
    </CheckboxRoot>
    <span v-else class="inline-flex min-h-11 min-w-11 md:min-h-8 md:min-w-8" />

    <div class="flex min-w-0 flex-1 items-center gap-2">
      <ImageIcon v-if="task.imageStorageId" :size="14" :stroke-width="1.75" class="shrink-0 text-tertiary" />
      <span
        :title="task.title"
        :class="[
          'min-w-0 truncate text-base md:text-sm',
          task.status === TaskStatus.completed ? 'text-tertiary line-through' : 'text-primary',
        ]"
      >
        {{ task.title }}
      </span>
    </div>

    <div v-if="hasRowMeta" class="ml-3 flex min-w-0 items-center gap-1.5">
      <div v-if="resolvedTaskTags.length" class="flex min-w-0 items-center gap-1 overflow-hidden">
        <button
          v-for="tag in resolvedTaskTags"
          :key="tag._id"
          type="button"
          class="inline-flex min-h-11 shrink-0 items-center rounded-full md:min-h-8"
          :aria-label="`Open tag ${tag.title}`"
          @click.stop="openTag(tag)"
        >
          <TagComponent :tag="tag" />
        </button>
      </div>
      <button
        v-if="listLabel"
        type="button"
        class="inline-flex min-h-11 max-w-32 shrink-0 items-center text-xs text-tertiary hover:text-secondary md:min-h-8"
        :aria-label="`Open list ${listLabel}`"
        @click.stop="openList"
      >
        <span class="truncate">{{ listLabel }}</span>
      </button>
      <FileText
        v-if="hasDescription"
        :stroke-width="1.75"
        class="h-3.5 w-3.5 shrink-0 text-tertiary"
        aria-hidden="true"
      />
      <button
        v-if="dateTimeEvent"
        type="button"
        class="inline-flex min-h-11 shrink-0 items-center gap-1 text-xs md:min-h-8"
        :class="isOverdue ? 'text-danger' : 'text-accent'"
        :aria-label="`Starts ${dateTimeEvent}`"
        :title="hasActiveRecurrence ? recurrenceText : undefined"
        @click.stop="openDue"
      >
        <Repeat v-if="hasActiveRecurrence" :stroke-width="1.75" class="h-3 w-3 shrink-0 text-tertiary" />
        <span>{{ dateTimeEvent }}</span>
      </button>
      <span v-else-if="isGoogleEvent && task.calendarName" class="text-xs text-tertiary">{{ task.calendarName }}</span>
    </div>
  </div>
  <DueScheduleOverlay
    :open="dueOpen"
    :can-edit="canEditDate"
    :current-due-time-ms="task.dueTime ?? null"
    :current-recurrence-rrule="currentRecurrenceRrule"
    @close="dueOpen = false"
    @apply="applyDue"
  />
</template>

<script lang="ts" setup>
import { useRoute, useRouter } from 'vue-router'
import { computed, inject, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Priority, TagStatus, TaskStatus } from '@karine/types'
import { isFutureSlot, seriesState } from '@karine/types/series'
import type { TaskView } from '@/types/Task'
import { useMarkTaskAsCompleted, useMarkTaskAsUncompleted, useUpdateTask } from '@/hooks/task.hooks'
import type { Tag } from '@/types/Tag'
import { assign, compact, find, get, includes, isNil, keyBy, map, mapValues, omitBy, pick, trim } from 'lodash'
import { taskRowListLabel } from '@karine/task-logic/tasks-frame'
import { useTags } from '@/hooks/tag.hooks'
import TagComponent from '../tags/TagComponent.vue'
import { TASK_LIST_HOTKEYS_KEY } from '@/composables/useTaskListHotkeys'
import { ImageIcon, Check, FileText, Repeat } from 'lucide-vue-next'
import { CheckboxIndicator, CheckboxRoot } from 'reka-ui'
import { FUTURE_SLOT_NOTICE, isGoogleLockedTask } from '@karine/task-logic/edit'
import { notify } from '@/lib/toast'
import {
  computeDateContext,
  formatTaskListDue,
  getPriorityTextClass,
  isOverdue as checkIsOverdue,
  toDueTimeMs,
} from '@karine/task-logic/pipeline'
import { formatSubtaskDueLabel } from '@karine/task-logic/web-list'
import { getRecurrenceDisplayText } from '@karine/recurrence/display'
import { getUserTimezone } from '@karine/datetime'
import { useTeams } from '@/hooks/team.hooks'
import { isOrgTaskRoute, resolveOrgId, resolveOrgTaskEditRouteName } from '@/logic/taskEditRoutes'
import { taskListKindForRoute } from '@/logic/taskListSurface'
import { tasksNavLocation } from '@/logic/tasksNavLocation'
import { useMe } from '@/hooks/me.hooks'
import DueScheduleOverlay from '@/components/tasks/DueScheduleOverlay.vue'
import type { DueScheduleFormValues } from '@karine/task-logic/composer'

const props = withDefaults(
  defineProps<{
    task: TaskView
    depth?: number
    nested?: boolean
  }>(),
  {
    depth: 0,
    nested: false,
  },
)

const depthPaddingStyle = computed(() => (props.depth > 0 ? { paddingLeft: `${props.depth * 12}px` } : undefined))

const route = useRoute()
const router = useRouter()
const { teams } = useTeams()
const me = useMe()

const isTaskOwner = computed(() => !!me.value?._id && props.task.ownerId === me.value._id)

const routeOrgId = computed(() => route.params.orgId as string | undefined)
const routeTeamId = computed(() => route.params.teamId as string | undefined)
const resolvedTeamId = computed(() => props.task.teamId || routeTeamId.value || '')
const resolvedOrgId = computed(() =>
  resolveOrgId({
    routeOrgId: routeOrgId.value,
    routeTeamId: routeTeamId.value,
    taskTeamId: props.task.teamId,
    teams: teams.value,
  }),
)

const isDashboard = computed(() => route.name === 'dashboard' || route.name === 'dashboard-edit-task')

const teamNameById = computed(() =>
  mapValues(
    keyBy(teams.value, (team) => team._id || team.id || ''),
    (team) => team.name,
  ),
)
const listLabel = computed(() =>
  taskRowListLabel({
    listKind: taskListKindForRoute(route.name as string | undefined),
    teamId: props.task.teamId,
    teamNameById: teamNameById.value,
  }),
)

const isOrgScoped = computed(() => isOrgTaskRoute(route.name as string | undefined))

const taskId = computed(() => route.params.taskId)

const isSelected = computed(() => taskId.value === props.task._id)

const hotkeys = inject(TASK_LIST_HOTKEYS_KEY, null)
const rowEl = ref<HTMLElement | null>(null)
const isKeyboardFocused = computed(() => hotkeys?.focusedTaskId.value === props.task._id)
const hasElevatedPriority = computed(() => includes([Priority.High, Priority.Medium], props.task.priority))
const priorityA11ySuffix = computed(() => (hasElevatedPriority.value ? `, ${props.task.priority} priority` : ''))

const editTask = async (id: string) => {
  const orgId = resolvedOrgId.value

  if (isDashboard.value) {
    if (!orgId) return

    router.push({
      name: 'dashboard-edit-task',
      params: {
        orgId,
        taskId: id,
      },
    })
  } else if (isOrgScoped.value) {
    if (!orgId) return

    router.push({
      name: resolveOrgTaskEditRouteName(route.name as string | undefined),
      params: {
        orgId,
        ...(route.params.tagId ? { tagId: route.params.tagId as string } : {}),
        taskId: id,
      },
    })
  } else {
    if (!orgId || !resolvedTeamId.value) return

    router.push({
      name: 'edit-task',
      params: {
        orgId,
        teamId: resolvedTeamId.value,
        taskId: id,
      },
    })
  }
}

const { data: tags, isPending: tagsIsPending, error: tagsError } = useTags()

const tagDict = computed(() => keyBy(tags.value ?? [], 'id'))

const loadingTagPlaceholder = (tagId: string): Tag => ({
  id: tagId,
  _id: tagId,
  createdAt: 0,
  title: 'loading…',
  color: 'gray',
  status: TagStatus.active,
  ownerId: '',
  teamId: '',
})

const resolvedTaskTags = computed(() => {
  const tagIds = props.task.tagIds ?? []
  if (tagsIsPending.value && !tagsError.value) {
    return map(tagIds, (tagId) => get(tagDict.value, tagId) ?? loadingTagPlaceholder(tagId))
  }
  return compact(map(tagIds, (tagId) => get(tagDict.value, tagId)))
})

const hasActiveRecurrence = computed(() => get(seriesState(props.task), 'recurrenceOn'))
const isGoogleEvent = computed(() => isGoogleLockedTask(props.task))

const recurrenceText = computed(() => getRecurrenceDisplayText(props.task.recurrence))

const dateContext = computed(() => computeDateContext({ nowMs: Date.now(), timezone: getUserTimezone() }))

const isOverdue = computed(() => checkIsOverdue(props.task, dateContext.value))

const isNotOpenYet = computed(() => isFutureSlot(props.task, dateContext.value.nowMs))

const dateTimeEvent = computed(() =>
  props.nested
    ? formatSubtaskDueLabel(props.task, dateContext.value)
    : formatTaskListDue(props.task, dateContext.value),
)

const hasDescription = computed(() => trim(props.task.description ?? '') !== '')

const hasRowMeta = computed(
  () =>
    resolvedTaskTags.value.length > 0 ||
    !!listLabel.value ||
    hasDescription.value ||
    !!dateTimeEvent.value ||
    (isGoogleEvent.value && !!props.task.calendarName),
)

const inboxTeamId = computed(() => {
  const inbox = find(teams.value, (team) => get(team, 'isDeletable') === false && team.orgId === resolvedOrgId.value)
  return inbox?._id || inbox?.id || ''
})

const dueOpen = ref(false)
const canEditDate = computed(() => !isGoogleEvent.value)
const currentRecurrenceRrule = computed(() => {
  const rrule = trim(String(get(props.task, ['recurrence', 'rrule']) ?? ''))
  return hasActiveRecurrence.value && rrule ? rrule : null
})

const updateTask = useUpdateTask(resolvedOrgId)

const openNav = (target: Parameters<typeof tasksNavLocation>[0]) => {
  const orgId = resolvedOrgId.value
  if (!orgId) return
  const location = tasksNavLocation(target, { orgId, inboxTeamId: inboxTeamId.value || null })
  if (!location) return
  void router.push(location)
}

const openTag = (tag: Tag) => {
  const tagId = tag._id || tag.id
  if (!tagId) return
  openNav({ kind: 'tag', tagId })
}

const openList = () => {
  const teamId = props.task.teamId
  if (!teamId) return
  openNav({ kind: 'list', teamId })
}

const openDue = () => {
  dueOpen.value = true
}

const recurrenceWrite = (values: DueScheduleFormValues): TaskView['recurrence'] | null => {
  const timezone = getUserTimezone()
  const nextRrule = trim(values.recurrenceRrule ?? '')
  if (!values.hasDueDate || !nextRrule) return null
  const existing = props.task.recurrence
  const kept = omitBy(pick(existing, ['exceptionOccurrences', 'endAt', 'previousTaskId', 'rootTaskId']), isNil)
  return assign({}, kept, {
    rrule: nextRrule,
    timezone: trim(String(get(existing, 'timezone') ?? '')) || timezone,
    isActive: true,
  })
}

const applyDue = async (values: DueScheduleFormValues) => {
  dueOpen.value = false
  if (!canEditDate.value) return
  const dueTime = toDueTimeMs({
    hasDueDate: values.hasDueDate,
    dueDate: values.dueDate,
    dueTime: values.dueTime,
    timezone: getUserTimezone(),
  })
  await updateTask(props.task._id, {
    dueTime,
    recurrence: recurrenceWrite(values),
  })
}

const markAsDone = async () => {
  if (isFutureSlot(props.task, Date.now())) {
    notify({ text: FUTURE_SLOT_NOTICE })
    return
  }
  await markAsDoneMutation(props.task._id)
}

const markAsUnDone = async () => {
  await markAsUnDoneMutation(props.task._id)
}

const onCompleteModelValue = (checked: boolean | 'indeterminate') => {
  if (checked === true) void markAsDone()
  else if (checked === false) void markAsUnDone()
}

const { mutateAsync: markAsDoneMutation } = useMarkTaskAsCompleted(resolvedOrgId)
const { mutateAsync: markAsUnDoneMutation } = useMarkTaskAsUncompleted(resolvedOrgId)

const onRowClick = () => {
  hotkeys?.setFocusedTaskId(props.task._id)
  void editTask(props.task._id)
}

const toggleComplete = () => {
  if (!isTaskOwner.value) return
  if (props.task.status === TaskStatus.completed) {
    void markAsUnDone()
    return
  }
  if (props.task.status === TaskStatus.active) {
    void markAsDone()
  }
}

let unregisterRow: (() => void) | undefined
onMounted(() => {
  unregisterRow = hotkeys?.registerRow(props.task._id, {
    open: () => {
      void editTask(props.task._id)
    },
    toggleComplete,
  })
})
onUnmounted(() => {
  unregisterRow?.()
})

watch(isKeyboardFocused, (focused) => {
  if (!focused) return
  void nextTick(() => {
    rowEl.value?.scrollIntoView({ block: 'nearest' })
  })
})
</script>
