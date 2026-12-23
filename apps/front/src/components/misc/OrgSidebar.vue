<template>
  <!-- trap-focus keeps this panel from aria-hiding portaled dialogs that open above it. -->
  <DrawerRoot v-model:open="drawerOpen" swipe-direction="left" modal="trap-focus">
    <DrawerPortal>
      <DrawerOverlay
        as="button"
        type="button"
        aria-label="Close navigation menu"
        class="org-drawer-overlay no-press-feedback fixed inset-0 z-drawer bg-scrim/50 md:hidden"
        @click="drawerOpen = false"
      />
      <!-- The overlay's scroll lock sets body pointer-events: none, and trap-focus content never re-enables its own. -->
      <DrawerContent
        class="org-drawer-panel pointer-events-auto fixed inset-y-0 left-0 z-drawer flex w-[290px] max-w-[90vw] border-r border-subtle bg-sidebar shadow-popover md:hidden"
      >
        <DrawerTitle class="sr-only">Navigation</DrawerTitle>
        <div class="flex-shrink-0 w-12">
          <SideBar />
        </div>
        <div v-if="!isHabitsRoute" class="flex-1 overflow-hidden">
          <ContextualSidebar
            @request-close-sidebar="drawerOpen = false"
            @request-open-create-list-modal="openCreateListModal"
            @request-open-create-task-modal="openCreateTaskModal"
            @request-open-create-filter-modal="openCreateFilterModal"
            @request-open-create-tag-modal="openCreateTagModal"
            @request-open-edit-list-modal="openEditListModal"
            @request-open-delete-list-modal="presentDeleteList"
            @request-open-edit-filter-modal="openEditFilterModal"
            @request-open-delete-filter-modal="presentDeleteFilter"
            @request-open-edit-tag-modal="openEditTagModal"
            @request-open-delete-tag-modal="presentDeleteTag"
          />
        </div>
      </DrawerContent>
    </DrawerPortal>
  </DrawerRoot>

  <div class="hidden md:block flex-shrink-0 w-[50px]">
    <SideBar />
  </div>
  <div v-if="!isHabitsRoute" class="hidden md:block flex-shrink-0 w-60 overflow-hidden">
    <ContextualSidebar
      @request-close-sidebar="drawerOpen = false"
      @request-open-create-list-modal="openCreateListModal"
      @request-open-create-task-modal="openCreateTaskModal"
      @request-open-create-filter-modal="openCreateFilterModal"
      @request-open-create-tag-modal="openCreateTagModal"
      @request-open-edit-list-modal="openEditListModal"
      @request-open-delete-list-modal="presentDeleteList"
      @request-open-edit-filter-modal="openEditFilterModal"
      @request-open-delete-filter-modal="presentDeleteFilter"
      @request-open-edit-tag-modal="openEditTagModal"
      @request-open-delete-tag-modal="presentDeleteTag"
    />
  </div>

  <RekaModal v-model:isOpen="isCreateModalOpen">
    <template #title>Create new list</template>
    <template #content>
      <form class="flex flex-col gap-2 mt-4" @submit.prevent="handleCreateTeam">
        <TextInput v-model="teamName" label="List name" placeholder="Enter list name" />
        <button
          type="submit"
          class="bg-accent min-h-11 md:min-h-8 text-on-accent text-base items-center justify-center rounded-md px-4"
        >
          Create list
        </button>
      </form>
    </template>
  </RekaModal>

  <RekaModal v-model:isOpen="isEditModalOpen">
    <template #title>Edit list</template>
    <template #content>
      <form class="flex flex-col gap-2 mt-4" @submit.prevent="handleEditTeam">
        <TextInput v-model="editTeamName" label="List name" placeholder="Enter list name" />
        <button
          type="submit"
          class="bg-accent min-h-11 md:min-h-8 text-on-accent text-base items-center justify-center rounded-md px-4"
        >
          Save changes
        </button>
      </form>
    </template>
  </RekaModal>

  <RekaModal v-model:isOpen="isEditTagModalOpen">
    <template #title>Edit tag</template>
    <template #content>
      <form class="flex flex-col gap-4 mt-4" @submit.prevent="handleEditTag">
        <TextInput v-model="editTagTitle" label="Tag name" placeholder="Enter tag name" />
        <div>
          <div class="text-base text-secondary mb-2">Color</div>
          <PresetColorSelector v-model="editTagColor" />
        </div>
        <button
          type="submit"
          class="bg-accent min-h-11 md:min-h-8 text-on-accent text-base items-center justify-center rounded-md px-4"
        >
          Save changes
        </button>
      </form>
    </template>
  </RekaModal>

  <RekaModal v-model:isOpen="isCreateTaskModalOpen">
    <template #title>Add task</template>
    <template #content>
      <form class="flex flex-col gap-2 mt-4" @submit.prevent="handleCreateTask">
        <TextInput v-model="newTaskTitle" label="Task name" placeholder="Enter task name" />
        <button
          type="submit"
          class="bg-accent min-h-11 md:min-h-8 text-on-accent text-base items-center justify-center rounded-md px-4"
        >
          Create task
        </button>
      </form>
    </template>
  </RekaModal>

  <CreateTagModal v-model:isOpen="isCreateTagModalOpen" @created="handleTagCreated" />

  <RekaModal v-model:isOpen="isCreateFilterModalOpen">
    <template #title>Create filter</template>
    <template #content>
      <DashboardForm
        class="mt-4"
        :orgId="orgId"
        :submit-fn="handleCreateFilter"
        inline-name-error
        @cancel="isCreateFilterModalOpen = false"
      />
    </template>
  </RekaModal>

  <RekaModal v-model:isOpen="isEditFilterModalOpen">
    <template #title>Edit filter</template>
    <template #content>
      <DashboardForm
        v-if="filterToEdit"
        class="mt-4"
        :orgId="orgId"
        :dashboard="filterToEdit"
        :submit-fn="handleEditFilter"
        @cancel="isEditFilterModalOpen = false"
      />
    </template>
  </RekaModal>
</template>

<script lang="ts" setup>
import { notify } from '@/lib/toast'
import { find, get, head, sortBy } from 'lodash'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { DrawerContent, DrawerOverlay, DrawerPortal, DrawerRoot, DrawerTitle } from 'reka-ui'
import { useRoute, useRouter } from 'vue-router'

import RekaModal from '@/components/atoms/RekaModal.vue'
import DashboardForm from '@/components/dashboards/DashboardForm.vue'
import PresetColorSelector from '@/components/atoms/PresetColorSelector.vue'
import CreateTagModal from '@/components/tags/CreateTagModal.vue'
import { DEFAULT_TAG_COLOR } from '@/constants/colors'
import TextInput from '@/components/forms/TextInput.vue'
import SideBar from '@/components/misc/SideBar.vue'
import ContextualSidebar from '@/components/misc/ContextualSidebar.vue'
import { useCreateDashboard, useDashboards, useDeleteDashboard, useUpdateDashboard } from '@/hooks/dashboard.hooks'
import { useTaskWriteTransport } from '@/hooks/useTaskWriteTransport'
import { useDeleteTag, useTags, useUpdateTag } from '@/hooks/tag.hooks'
import { useCreateTeam, useDeleteTeam, useTeams, useUpdateTeam, isOptimisticTeamId } from '@/hooks/team.hooks'
import {
  createManageSaveChrome,
  manageSaveLeaveIntent,
  type ManageSavePresent,
} from '@karine/task-logic/manage-save-chrome'
import { createdTaskComposerLocation } from '@/logic/taskEditRoutes'
import { createTitleOnlyTaskChrome, type TitleOnlyCreatePresent } from '@/logic/titleOnlyCreateChrome'
import { createTasksDrawerDeleteChrome, type TasksDrawerDeletePresent } from '@karine/task-logic/tasks-drawer-chrome'
import { leaveRoute } from '@/logic/leaveRoute'
import { resolveTasksDrawerSelectedList } from '@/logic/tasksNavLocation'
import { presentConfirmWithButtons } from '@/composables/useConfirmDialog'
import { getUserTimezone } from '@karine/datetime'
import { TagStatus } from '@karine/types'
import type { Team } from '@/types/Team'
import type { Tag } from '@/types/Tag'
import type { Dashboard } from '@/types/Dashboard'

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
}>()

const drawerOpen = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const desktopNavQuery = window.matchMedia('(min-width: 768px)')
const closeDrawerOnDesktop = () => {
  if (desktopNavQuery.matches) drawerOpen.value = false
}

onMounted(() => {
  closeDrawerOnDesktop()
  desktopNavQuery.addEventListener('change', closeDrawerOnDesktop)
})

onBeforeUnmount(() => {
  desktopNavQuery.removeEventListener('change', closeDrawerOnDesktop)
})

const route = useRoute()
const router = useRouter()
const orgId = computed(() => route.params.orgId as string)
const isHabitsRoute = computed(() => route.name === 'org-habits')
const currentTeamId = computed(() => route.params.teamId as string)
const currentTagId = computed(() => route.params.tagId as string | undefined)
const currentFilterId = computed(() => route.query.filterId as string | undefined)
const currentQuery = computed(() => route.query)
const hasSpecialQuery = computed(() => {
  const q = currentQuery.value
  return !!(q.date || q.status || q.tags || q.priorities || q.noTags || q.title)
})
const { teams } = useTeams()
const inboxTeamId = computed(() => {
  const inbox = find(teams.value, (team) => get(team, 'isDeletable') === false && team.orgId === orgId.value)
  return inbox?._id || inbox?.id || ''
})
const { data: dashboardsData } = useDashboards(orgId)
const firstDashboardId = computed(() => get(head(sortBy(dashboardsData.value ?? [], '_creationTime')), '_id') ?? null)
const selectedList = computed(() =>
  resolveTasksDrawerSelectedList({
    routeName: route.name as string,
    teamId: currentTeamId.value,
    tagId: currentTagId.value,
    filterId: currentFilterId.value,
    inboxTeamId: inboxTeamId.value || null,
    firstDashboardId: firstDashboardId.value,
    hasSpecialQuery: hasSpecialQuery.value,
  }),
)
const createTeam = useCreateTeam()
const deleteTeam = useDeleteTeam()
const updateTeam = useUpdateTeam()
const updateTag = useUpdateTag()
const deleteTag = useDeleteTag()
const createDashboard = useCreateDashboard()
const updateDashboard = useUpdateDashboard()
const deleteDashboard = useDeleteDashboard()
const writes = useTaskWriteTransport(orgId)
const { data: tagsData } = useTags({ status: TagStatus.active })

const isCreateModalOpen = ref(false)
const isEditModalOpen = ref(false)
const isEditTagModalOpen = ref(false)
const isCreateTaskModalOpen = ref(false)
const isCreateTagModalOpen = ref(false)
const isCreateFilterModalOpen = ref(false)
const isEditFilterModalOpen = ref(false)
const teamName = ref('')
const editTeamName = ref('')
const editTagTitle = ref('')
const editTagColor = ref(DEFAULT_TAG_COLOR)
const newTaskTitle = ref('')
const teamToEdit = ref<Team | null>(null)
const teamForNewTask = ref<Team | null>(null)
const tagToEdit = ref<Tag | null>(null)
const filterToEdit = ref<Dashboard | null>(null)

const getTeamId = (team: Team | undefined) => team?._id || team?.id || ''

const manageSavePresent = (): ManageSavePresent => ({
  alert: (title, message) => notify({ title, text: message, type: 'error' }),
  navigate: leaveRoute(router),
})

const tasksDrawerDeletePresent: TasksDrawerDeletePresent = {
  alert: (title, message) => notify({ title, text: message, type: 'error' }),
  confirm: presentConfirmWithButtons,
  toast: (message) => notify({ title: 'Success', text: message, type: 'success' }),
  navigate: leaveRoute(router),
}

const tasksDrawerDeleteChrome = createTasksDrawerDeleteChrome({ present: tasksDrawerDeletePresent })

const titleOnlyCreatePresent: TitleOnlyCreatePresent = {
  alert: (title, message) => notify({ title, text: message, type: 'error' }),
  toast: (message) => notify({ title: 'Success', text: message, type: 'success' }),
}

const titleOnlyCreateChrome = createTitleOnlyTaskChrome({
  create: (input) => writes.createTitleOnly(input),
  present: titleOnlyCreatePresent,
  onCreated: ({ id }) => {
    const team = teamForNewTask.value
    const nextTeamId = getTeamId(team ?? undefined)
    const nextOrgId = get(team, 'orgId') || orgId.value
    if (!nextOrgId || !nextTeamId) return
    void router.push(
      createdTaskComposerLocation({
        orgId: nextOrgId,
        taskId: id,
        teamId: nextTeamId,
      }),
    )
  },
})

const closeMobileDrawer = () => {
  drawerOpen.value = false
}

const openCreateListModal = () => {
  closeMobileDrawer()
  isCreateModalOpen.value = true
}

const openCreateTaskModal = (team: Team) => {
  closeMobileDrawer()
  teamForNewTask.value = team
  newTaskTitle.value = ''
  isCreateTaskModalOpen.value = true
}

const openCreateTagModal = () => {
  closeMobileDrawer()
  isCreateTagModalOpen.value = true
}

const openCreateFilterModal = () => {
  closeMobileDrawer()
  isCreateFilterModalOpen.value = true
}

const presentDeleteList = (team: Team) => {
  closeMobileDrawer()
  void tasksDrawerDeleteChrome.deleteList({
    orgId: orgId.value ?? '',
    teamId: getTeamId(team),
    selected: selectedList.value,
    inboxTeamId: inboxTeamId.value || null,
    write: ({ teamId }) => deleteTeam(teamId),
  })
}

const openEditListModal = (team: Team) => {
  closeMobileDrawer()
  teamToEdit.value = team
  editTeamName.value = team.name
  isEditModalOpen.value = true
}

const openEditTagModal = (tag: Tag) => {
  closeMobileDrawer()
  tagToEdit.value = tag
  editTagTitle.value = tag.title
  editTagColor.value = tag.color || DEFAULT_TAG_COLOR
  isEditTagModalOpen.value = true
}

const presentDeleteTag = (tag: Tag) => {
  closeMobileDrawer()
  void tasksDrawerDeleteChrome.deleteTag({
    orgId: orgId.value ?? '',
    tagId: tag._id,
    selected: selectedList.value,
    inboxTeamId: inboxTeamId.value || null,
    write: ({ tagId }) => deleteTag(tagId),
  })
}

const openEditFilterModal = (filter: Dashboard) => {
  closeMobileDrawer()
  filterToEdit.value = filter
  isEditFilterModalOpen.value = true
}

const presentDeleteFilter = (filter: Dashboard) => {
  closeMobileDrawer()
  void tasksDrawerDeleteChrome.deleteFilter({
    orgId: orgId.value ?? '',
    dashboardId: filter._id,
    selected: selectedList.value,
    inboxTeamId: inboxTeamId.value || null,
    write: ({ dashboardId }) => deleteDashboard(dashboardId, orgId.value),
  })
}

const handleCreateTeam = async () => {
  const result = await createManageSaveChrome({ present: manageSavePresent() }).save({
    entity: 'list',
    mode: 'create',
    orgId: orgId.value ?? '',
    name: teamName.value,
    write: async ({ orgId: nextOrgId, name }) => {
      const team = await createTeam({ name, orgId: nextOrgId })
      const teamId = getTeamId(team)
      if (!teamId || isOptimisticTeamId(teamId)) return null
      return { _id: teamId }
    },
  })
  if (result.kind !== 'done') return
  notify({
    title: 'Success',
    text: 'List created successfully',
    type: 'success',
  })
  isCreateModalOpen.value = false
  teamName.value = ''
}

const handleCreateTask = async () => {
  const team = teamForNewTask.value
  const teamId = getTeamId(team ?? undefined)
  if (!team || !teamId) return

  const result = await titleOnlyCreateChrome.submit({
    title: newTaskTitle.value,
    teamId,
    tagCatalog: tagsData.value ?? [],
    parseOptions: { now: Date.now(), timezone: getUserTimezone() },
  })
  if (result.kind !== 'done') return

  isCreateTaskModalOpen.value = false
  newTaskTitle.value = ''
  teamForNewTask.value = null
}

const handleEditTeam = async () => {
  const team = teamToEdit.value
  const teamId = getTeamId(team ?? undefined)
  if (!team || !teamId) return

  const result = await createManageSaveChrome({ present: manageSavePresent() }).save({
    entity: 'list',
    mode: 'edit',
    orgId: team.orgId || orgId.value || '',
    name: editTeamName.value,
    listId: teamId,
    write: ({ name, listId }) =>
      updateTeam(listId, {
        name,
        orgId: team.orgId || orgId.value,
      }),
  })
  if (result.kind !== 'done') return
  notify({
    title: 'Success',
    text: 'List updated successfully',
    type: 'success',
  })
  isEditModalOpen.value = false
  teamToEdit.value = null
  editTeamName.value = ''
}

const handleEditTag = async () => {
  const tag = tagToEdit.value
  if (!tag) return

  const result = await createManageSaveChrome({ present: manageSavePresent() }).save({
    entity: 'tag',
    mode: 'edit',
    orgId: orgId.value ?? '',
    title: editTagTitle.value,
    tagId: tag._id,
    write: ({ title, tagId }) =>
      updateTag(tagId, {
        ...tag,
        title,
        color: editTagColor.value,
      }),
  })
  if (result.kind !== 'done') return
  notify({
    title: 'Success',
    text: 'Tag updated successfully',
    type: 'success',
  })
  isEditTagModalOpen.value = false
  tagToEdit.value = null
  editTagTitle.value = ''
  editTagColor.value = DEFAULT_TAG_COLOR
}

const handleTagCreated = (createdTag: Pick<Tag, '_id' | 'title'> & { id?: string }) => {
  const tagId = createdTag?._id || createdTag?.id
  if (tagId && orgId.value) {
    leaveRoute(router)(manageSaveLeaveIntent({ entity: 'tag', orgId: orgId.value, id: tagId }))
  }
}

const handleCreateFilter = async (payload: { name: string; teamIds: string[] }) => {
  const result = await createManageSaveChrome({ present: manageSavePresent() }).save({
    entity: 'filter',
    mode: 'create',
    orgId: orgId.value ?? '',
    name: payload.name,
    write: ({ orgId: nextOrgId, name }) =>
      createDashboard({
        name,
        orgId: nextOrgId,
        teamIds: payload.teamIds,
      }),
  })
  if (result.kind !== 'done') return
  notify({
    title: 'Success',
    text: 'Filter created successfully',
    type: 'success',
  })
  isCreateFilterModalOpen.value = false
}

const handleEditFilter = async (payload: { name: string; teamIds: string[] }) => {
  const filterRow = filterToEdit.value
  if (!filterRow) return

  const result = await createManageSaveChrome({ present: manageSavePresent() }).save({
    entity: 'filter',
    mode: 'edit',
    orgId: orgId.value ?? '',
    name: payload.name,
    filterId: filterRow._id,
    write: ({ name, filterId }) =>
      updateDashboard(filterId, {
        name,
        teamIds: payload.teamIds,
      }),
  })
  if (result.kind !== 'done') return
  notify({
    title: 'Success',
    text: 'Filter updated successfully',
    type: 'success',
  })
  isEditFilterModalOpen.value = false
  filterToEdit.value = null
}
</script>

<style scoped>
:deep(.org-drawer-overlay[data-state='open']) {
  animation: org-drawer-fade-in 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

:deep(.org-drawer-overlay[data-state='closed']) {
  animation: org-drawer-fade-out 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

:deep(.org-drawer-panel) {
  transform: translateX(var(--drawer-swipe-movement-x, 0px));
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}

:deep(.org-drawer-panel[data-swiping]) {
  transition: none;
}

:deep(.org-drawer-panel[data-state='open']) {
  animation: org-drawer-in 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

:deep(.org-drawer-panel[data-state='closed']) {
  animation: org-drawer-out 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes org-drawer-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes org-drawer-fade-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes org-drawer-in {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(var(--drawer-swipe-movement-x, 0px));
  }
}

@keyframes org-drawer-out {
  from {
    transform: translateX(var(--drawer-swipe-movement-x, 0px));
  }
  to {
    transform: translateX(-100%);
  }
}
</style>
