<template>
  <div ref="listRoot" class="flex flex-col h-full overflow-hidden">
    <ListFrame>
      <div class="flex-shrink-0">
        <Navbar :show-filters="!isSharedInbox" :show-status-tabs="false" />
      </div>
      <div v-if="canAddTask" class="px-4 pb-3 flex-shrink-0">
        <AddTaskBar
          :default-due-time-ms="defaultDueTimeMs"
          :default-tag-ids="defaultTagIds"
          :default-team-id="effectiveTeamId"
          :teams="addTeams"
          :tags="addTags"
          :reset-token="addReset"
          @submit="newTask"
        />
      </div>
      <div v-if="!listLoaded" class="flex-1 min-h-0" />
      <div v-else-if="listLoaded && display.isEmpty" class="justify-items-center flex-1 min-h-0">
        <p v-if="emptyTitle" class="text-sm font-medium text-secondary">{{ emptyTitle }}</p>
        <span class="text-sm text-tertiary">{{ emptyStateMessage }}</span>
      </div>
      <div v-else-if="useFlatListView" class="min-h-0 flex-1 overflow-y-auto pb-8">
        <div class="overflow-hidden px-2">
          <ListElement
            v-for="node in display.roots"
            :key="getTaskListKey(node.task)"
            :task="node.task"
            :children="node.children"
          />
        </div>
      </div>
      <div v-else class="flex-1 overflow-y-auto min-h-0 px-2 pb-16 md:pb-4">
        <GroupedTaskSections :buckets="display.buckets" :root-id-by-task-id="display.rootIdByTaskId" />
      </div>
    </ListFrame>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { notify } from '@/lib/toast'
import AddTaskBar, { type AddTaskDraft } from '@/components/tasks/AddTaskBar.vue'
import ListFrame from '@/components/tasks/ListFrame.vue'
import Navbar from '@/components/tasks/Navbar.vue'
import GroupedTaskSections from '@/components/tasks/GroupedTaskSections.vue'
import ListElement from '@/components/tasks/ListElement.vue'
import { useTaskListHotkeys } from '@/composables/useTaskListHotkeys'
import { assign, compact, filter, find, get, map, uniq } from 'lodash'
import type { TaskView } from '@/types/Task'
import { useTasks } from '@/hooks/task.hooks'
import { useTaskWriteTransport } from '@/hooks/useTaskWriteTransport'
import { useLocalDay } from '@/hooks/useLocalDay'
import { useSharedInboxTasks } from '@/hooks/taskSharing.hooks'
import { useTags } from '@/hooks/tag.hooks'
import { useTeams } from '@/hooks/team.hooks'
import { createdTaskComposerLocation } from '@/logic/taskEditRoutes'
import { createTitleOnlyTaskChrome, type TitleOnlyCreatePresent } from '@/logic/titleOnlyCreateChrome'
import { resolveTaskListSurface } from '@/logic/taskListSurface'
import { resolveTaskListPipelineConfig } from '@karine/task-logic/pipeline'
import { displayWebList } from '@karine/task-logic/web-list'
import { getUserTimezone } from '@karine/datetime'
import { TagStatus } from '@karine/types'

const route = useRoute()
const router = useRouter()
const routeName = computed(() => route.name as string)
const orgId = computed(() => route.params.orgId as string | undefined)
const teamId = computed(() => route.params.teamId as string)

const surface = computed(() => resolveTaskListSurface(routeName.value))
const pipelineKind = computed(() => get(surface.value, 'pipelineKind'))
const canAddTask = computed(() => get(surface.value, 'canAddTask'))
const isSharedInbox = computed(() => get(surface.value, 'dataSource') === 'sharedInbox')
const useFlatListView = computed(() => get(surface.value, 'view') === 'flat')
const emptyStateMessage = computed(() => get(surface.value, 'emptyMessage'))
const emptyTitle = computed(() => get(surface.value, 'emptyTitle'))
const listExtraParams = computed(() => get(surface.value, 'query'))

const { teams } = useTeams()
const inboxTeamId = computed(() => {
  const inbox = find(teams.value, (t) => !get(t, 'isDeletable') && t.orgId === orgId.value)
  return inbox?._id || inbox?.id || ''
})
const isOrgInbox = computed(() => get(surface.value, 'title') === 'Inbox')

const localDay = useLocalDay()

const taskViewDefaults = computed(() => {
  const defaults: { tagIds?: string[] } = {}
  if (activeTagId.value) {
    defaults.tagIds = [activeTagId.value]
  }
  return defaults
})

const defaultDueTimeMs = computed(() => (pipelineKind.value === 'today' ? localDay.value.todayStartMs : null))
const defaultTagIds = computed(() => taskViewDefaults.value.tagIds ?? [])

const scopedTeamIds = computed(() => {
  if (teamId.value) return [teamId.value]
  if (isOrgInbox.value && inboxTeamId.value) return [inboxTeamId.value]
  return undefined
})

const effectiveTeamId = computed(() => teamId.value || inboxTeamId.value)
const createTagCatalog = computed(() => allTags.value ?? [])
const { data: allTags } = useTags({
  status: TagStatus.active,
})
const addTeams = computed(() =>
  map(
    filter(teams.value ?? [], (team) => get(team, 'orgId') === orgId.value),
    (team) => ({ id: String(team._id || team.id), name: team.name }),
  ),
)
const addTags = computed(() => map(allTags.value ?? [], (tag) => ({ id: tag._id, title: tag.title, color: tag.color })))
const addReset = ref(0)
watch([() => get(surface.value, 'title'), teamId, () => route.params.tagId], () => {
  addReset.value += 1
})
const activeTagId = computed(() => route.params.tagId as string | undefined)
const listRoot = ref<HTMLElement | null>(null)
useTaskListHotkeys({
  canAddTask,
  root: listRoot,
})

const { tasks: sharedInboxTasks, isPending: isSharedInboxPending } = useSharedInboxTasks()
const { tasks: listTasks, isLoadingTasks } = useTasks(orgId, scopedTeamIds, listExtraParams)
const tasks = computed(() => (isSharedInbox.value ? sharedInboxTasks.value : listTasks.value))

const getTaskListKey = (task: TaskView): string => `${task.id}:${task.dueTime ?? 'nodeadline'}`

const listLoaded = computed(() => !(isSharedInbox.value ? isSharedInboxPending.value : isLoadingTasks.value))

// Reading the local day re-runs the pipeline when the day turns over, not only when the Tasks change.
const display = computed(() =>
  displayWebList(tasks.value ?? [], resolveTaskListPipelineConfig(pipelineKind.value ?? 'allDates'), {
    nowMs: Date.now(),
    timezone: localDay.value.timezone,
  }),
)

const pendingDraft = ref<AddTaskDraft | null>(null)

const writes = useTaskWriteTransport(orgId)

const titleOnlyCreatePresent: TitleOnlyCreatePresent = {
  alert: (title, message) => notify({ title, text: message, type: 'error' }),
  toast: (message) => notify({ title: 'Success', text: message, type: 'success' }),
}

const titleOnlyCreateChrome = createTitleOnlyTaskChrome({
  create: (input) => {
    const draft = pendingDraft.value
    if (!draft) return writes.createTitleOnly(input)
    const tagIds = uniq(compact([...(input.tagIds ?? []), ...draft.tagIds]))
    return writes.createTitleOnly(
      assign({}, input, {
        ...(draft.teamId ? { teamId: draft.teamId } : {}),
        ...(draft.dueTimeMs != null ? { dueTime: draft.dueTimeMs } : {}),
        ...(draft.priority ? { priority: draft.priority } : {}),
        ...(draft.description ? { description: draft.description } : {}),
        ...(draft.recurrenceRrule
          ? { recurrence: { rrule: draft.recurrenceRrule, timezone: getUserTimezone(), isActive: true as const } }
          : {}),
        ...(tagIds.length ? { tagIds } : {}),
      }),
    )
  },
  present: titleOnlyCreatePresent,
  onCreated: ({ id }) => {
    const org = orgId.value
    if (!org) return
    void router.push(
      createdTaskComposerLocation({
        orgId: org,
        taskId: id,
        routeName: routeName.value,
        teamId: teamId.value,
        tagId: activeTagId.value,
      }),
    )
  },
})

const newTask = async (draft: AddTaskDraft) => {
  pendingDraft.value = draft
  const result = await titleOnlyCreateChrome.submit({
    title: draft.title,
    teamId: draft.teamId || effectiveTeamId.value,
    tagCatalog: createTagCatalog.value,
    parseOptions: { now: Date.now(), timezone: getUserTimezone() },
    viewDefaults: taskViewDefaults.value,
  })
  pendingDraft.value = null
  if (result.kind !== 'done') return
  addReset.value += 1
}
</script>

<style lang="scss" scoped>
.task-section {
  @apply bg-app;

  position: relative;

  & li:hover {
    @apply bg-app;
  }
}
</style>
