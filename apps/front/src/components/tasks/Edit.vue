<template>
  <div
    ref="swipeContainerRef"
    role="region"
    aria-label="Edit task"
    class="flex h-full min-h-0 flex-1 flex-col bg-app"
    @touchstart.stop="stopSwipePropagation"
    @touchmove.stop="stopSwipePropagation"
    @touchend.stop="stopSwipePropagation"
    @touchcancel.stop="stopSwipePropagation"
  >
    <form v-if="!isLoadingTaskById" class="flex min-h-0 flex-1 flex-col" @submit.stop.prevent="commitSave">
      <div
        v-if="hasChromeRow('googleSyncBanner')"
        class="mx-4 mt-3 flex items-center gap-2 rounded-lg bg-hover px-3 py-2 text-sm text-secondary"
      >
        <GoogleGlyph class="text-secondary" />
        <span>{{ chromeBannerCopy }}</span>
      </div>
      <div class="flex min-h-12 shrink-0 items-center gap-0.5 border-b border-subtle px-1">
        <ButtonIcon
          ariaLabel="Close task details"
          :icon="ChevronLeft"
          iconButtonClass="min-h-11 min-w-11 text-secondary"
          @click="closeComposer"
        />
        <button
          v-if="showCompleteControl"
          type="button"
          aria-label="Complete"
          class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-hover"
          @click="complete"
        >
          <span class="h-4 w-4 rounded-sm border-[1.5px] border-current bg-transparent" :class="priorityClass" />
        </button>
        <button
          type="button"
          aria-label="Start date"
          class="inline-flex min-h-11 min-w-0 items-center gap-1.5 overflow-hidden rounded-md px-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-hover disabled:opacity-55"
          :class="dateLineClass"
          :disabled="!chromePlan.fieldLock.canEditDateTime"
          @mousedown.prevent
          @click="openDate('calendar', $event.currentTarget)"
        >
          <Calendar class="h-3.5 w-3.5 shrink-0" />
          <span class="min-w-0 truncate">{{ dateLineLabel }}</span>
        </button>
        <button
          type="button"
          :aria-label="repeatLabel"
          class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-hover disabled:opacity-55"
          :class="dueChip.recurrenceRrule ? 'text-primary' : 'text-secondary'"
          :disabled="!chromePlan.fieldLock.canEditDateTime"
          @mousedown.prevent
          @click="openDate('repeat', $event.currentTarget)"
        >
          <Repeat class="h-3.5 w-3.5" />
        </button>
        <button
          v-if="dueChipShowEnd"
          type="button"
          aria-label="End"
          class="inline-flex min-h-11 items-center rounded-md px-2 text-sm text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:bg-hover disabled:opacity-55"
          :disabled="isPausePending"
          @mousedown.prevent
          @click="pause"
        >
          End
        </button>
        <button
          v-if="dueChipShowResume"
          type="button"
          aria-label="Resume"
          class="inline-flex min-h-11 items-center rounded-md px-2 text-sm text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent active:bg-hover disabled:opacity-55"
          :disabled="isResumePending"
          @mousedown.prevent
          @click="resume"
        >
          Resume
        </button>
        <span class="flex-1" />
        <span
          v-if="delegateCounts"
          class="px-1 text-sm text-accent"
          :title="`${delegateCounts.marked} of ${delegateCounts.total} delegates marked My Done`"
        >
          {{ delegateCounts.marked }}/{{ delegateCounts.total }}
        </span>
        <PopoverRoot
          v-if="hasChromeRow('priority')"
          :open="menu === 'priority'"
          @update:open="(open) => onMenuOpen('priority', open)"
        >
          <PopoverTrigger as-child>
            <button
              type="button"
              aria-label="Priority"
              class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-hover disabled:opacity-55"
              :disabled="chromePlan.fieldLock.isGoogleTask"
              @mousedown.prevent
            >
              <Flag class="h-4 w-4" :class="priorityClass" />
            </button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              align="end"
              :side-offset="8"
              class="z-dropdown rounded-lg border bg-overlay p-2 text-primary shadow-popover outline-none"
            >
              <TickPriorityFlags :fields="fields" @command="onMenuCommand" />
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto">
        <input
          ref="titleRef"
          v-model="titleDraft"
          class="field-control h-auto w-full bg-transparent px-4 pb-1 pt-4 text-lg font-semibold text-primary caret-accent outline-none placeholder:text-tertiary"
          aria-label="Task title"
          placeholder="Task title"
          autocomplete="off"
          spellcheck="false"
          :disabled="chromePlan.fieldLock.isGoogleTask"
          @blur="onTitleBlur"
          @keydown="onTitleKey"
        />
        <div class="px-2 pb-1">
          <form.Field name="description">
            <template v-slot="{ field }">
              <DescriptionField
                ref="descriptionFieldRef"
                :name="field.name"
                :modelValue="field.state.value"
                :disabled="chromePlan.fieldLock.isGoogleTask"
                placeholder="Write something"
                @blur="() => field.handleBlur()"
                @update:model-value="field.handleChange"
              />
            </template>
          </form.Field>
        </div>
        <div class="flex flex-wrap items-center gap-2 px-4 py-2">
          <span v-for="pill in tagPills" :key="pill.tag.id" class="group relative inline-flex">
            <TagComponent :tag="pill.tag" />
            <!-- The x sits mostly outside its chip, over the Add tag hit area, so it takes the pointer while hidden. -->
            <button
              type="button"
              :aria-label="`Remove ${pill.tag.title}`"
              class="absolute right-0 top-0 z-sticky inline-flex h-4 w-4 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-active text-primary opacity-0 before:absolute before:content-[''] group-hover:opacity-100 group-hover:before:-inset-3.5 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 [@media(hover:none)]:before:-inset-3.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-active group-hover:disabled:opacity-55 group-focus-within:disabled:opacity-55 [@media(hover:none)]:disabled:opacity-55"
              :disabled="chromePlan.fieldLock.isGoogleTask"
              @mousedown.prevent
              @click="onMenuCommand({ command: pill.command, dismiss: false })"
            >
              <X class="h-2.5 w-2.5" />
            </button>
          </span>
          <PopoverRoot :open="menu === 'tags'" @update:open="(open) => onMenuOpen('tags', open)">
            <PopoverTrigger as-child>
              <button
                type="button"
                aria-label="Add tag"
                class="relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-accent text-accent before:absolute before:-inset-2.5 before:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-hover disabled:opacity-55"
                :disabled="chromePlan.fieldLock.isGoogleTask"
                @mousedown.prevent
              >
                <Plus class="h-3.5 w-3.5" />
              </button>
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent align="start" :side-offset="8" class="z-dropdown outline-none">
                <TickTagCard
                  surface="sidebar"
                  :fields="fields"
                  :tags="tagChoices"
                  @command="onMenuCommand"
                  @close="menu = null"
                />
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>
        </div>
        <div v-if="baseTaskId" class="px-4">
          <div
            v-for="row in subtaskRows"
            :key="row.taskId"
            class="flex min-h-11 md:min-h-9 items-center gap-2 border-b border-subtle"
          >
            <button
              type="button"
              class="inline-flex min-h-11 min-w-11 md:min-h-9 md:min-w-6 items-center justify-center md:justify-start rounded-md active:bg-hover"
              :aria-label="row.completed ? 'Mark subtask as active' : 'Mark subtask as completed'"
              @click="toggleSubtask(row)"
            >
              <span
                class="inline-flex h-4 w-4 items-center justify-center rounded-sm border-[1.5px] border-current"
                :class="row.completed ? 'bg-current text-tertiary' : 'text-priority-none'"
              >
                <Check v-if="row.completed" class="h-2.5 w-2.5 text-on-accent" />
              </span>
            </button>
            <span
              class="min-w-0 flex-1 truncate text-base md:text-sm"
              :class="row.completed ? 'text-tertiary line-through' : 'text-primary'"
            >
              {{ row.title }}
            </span>
            <span v-if="row.dueLabel" class="shrink-0 text-xs" :class="row.overdue ? 'text-danger' : 'text-accent'">
              {{ row.dueLabel }}
            </span>
          </div>
          <input
            v-if="subtaskDraftOpen"
            ref="subtaskInputRef"
            v-model="subtaskDraft"
            type="text"
            aria-label="Subtask title"
            class="min-h-11 md:min-h-9 w-full border-b border-subtle bg-transparent text-base md:text-sm text-primary outline-none placeholder:text-tertiary"
            @keydown.enter.prevent="submitSubtask"
          />
          <button
            type="button"
            class="inline-flex min-h-11 md:min-h-9 items-center text-base md:text-sm text-accent active:opacity-70"
            @click="beginSubtask"
          >
            + Add Subtask
          </button>
        </div>
        <TaskReminders
          v-if="hasChromeRow('reminders')"
          :task-id="taskId"
          :due-time-ms="dueChip.dueTimeMs"
          :is-complete="isTaskComplete"
        />
        <TaskHabitThread v-if="hasChromeRow('habitThread')" :task-id="taskId" />
        <div v-if="hasChromeRow('attachments')" class="px-4 py-2">
          <input ref="fileInputRef" type="file" accept="image/*" class="hidden" @change="selectImageFromInput" />
          <div v-if="displayImageUrl" class="relative inline-block">
            <button
              type="button"
              class="block rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label="Open task image"
              @click="openTaskImage"
            >
              <img
                :src="displayImageUrl"
                class="h-30 w-40 rounded-lg object-cover"
                :class="isUploadingImage ? 'opacity-50' : ''"
              />
            </button>
            <button
              type="button"
              aria-label="Remove image"
              class="absolute top-1.5 right-1.5 flex min-h-11 min-w-11 items-center justify-center rounded-full bg-scrim/55 hover:bg-scrim/70"
              @click.prevent.stop="removeImage"
            >
              <X :size="16" class="text-primary" />
            </button>
          </div>
          <TaskEditImageUrlSource
            v-for="(attachment, index) in attachmentImageRows"
            :key="attachment.storageId"
            :storage-id="attachment.storageId"
            :task-id="baseTaskId ?? ''"
            :order="attachmentOrderOffset + index"
            :label="attachment.fileName ?? 'Task image'"
            :can-export="true"
            @register="registerTaskEditImage"
          />
          <button
            v-if="!displayImageUrl"
            type="button"
            class="inline-flex min-h-11 md:min-h-8 items-center gap-2 rounded-md px-2 text-base md:text-sm text-secondary hover:bg-hover hover:text-primary"
            :disabled="isUploadingImage"
            @click.prevent.stop="triggerImageUpload"
          >
            <Camera :size="16" />
            <span>Add image</span>
          </button>
        </div>
        <div v-if="hasChromeRow('placeOnList')" class="px-4 py-2">
          <p class="mb-3 text-sm text-secondary">Move this shared task from Shared Inbox onto one of your lists.</p>
          <PlaceTaskPicker :task-id="taskId" :is-placing="isPlacing" @place="place" />
        </div>
        <div v-if="hasChromeRow('myDone')" class="flex items-center justify-between gap-4 px-4 py-2">
          <p class="text-sm leading-relaxed text-secondary">
            Mark your part done without completing the task for everyone.
          </p>
          <Switch
            :model-value="myDone"
            tone="success"
            :pending="isMyDonePending"
            :label="myDone ? 'Clear My Done for you only' : 'Mark this done for you only'"
            @update:model-value="handleToggleMyDone"
          />
        </div>
      </div>
      <div v-if="showDetailShelf" class="flex shrink-0 items-center justify-between border-t border-subtle px-2 py-1">
        <PopoverRoot
          v-if="hasChromeRow('teamSelector')"
          :open="menu === 'list'"
          @update:open="(open) => onMenuOpen('list', open)"
        >
          <PopoverTrigger as-child>
            <button
              type="button"
              aria-label="List"
              class="inline-flex min-h-11 max-w-[70%] items-center gap-2 rounded-md px-2 text-sm text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-hover disabled:opacity-55"
              :disabled="chromePlan.fieldLock.isGoogleTask"
              @mousedown.prevent
            >
              <ArrowLeftRight class="h-4 w-4 shrink-0 text-secondary" />
              <span class="truncate">{{ listChipLabel }}</span>
            </button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent align="start" :side-offset="8" class="z-dropdown outline-none">
              <TickListCard :fields="fields" :lists="listChoices" :pick-dismisses="true" @command="onMenuCommand" />
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
        <span v-else />
        <div class="flex items-center">
          <button
            v-if="chromePlan.header.showDiscard"
            type="button"
            class="min-h-11 rounded-md px-2 text-sm text-danger focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            @click="discardRecurrenceHere"
          >
            Discard
          </button>
          <button
            v-if="chromePlan.header.trailing === 'save'"
            type="button"
            class="min-h-11 rounded-md px-2 text-sm font-semibold text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            @click="commitSave"
          >
            Save
          </button>
          <DropdownMenuRoot v-if="moreActions.length > 0">
            <DropdownMenuTrigger as-child>
              <button
                type="button"
                aria-label="More task actions"
                class="flex min-h-11 min-w-11 items-center justify-center rounded-md text-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:bg-hover"
              >
                <Ellipsis class="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent
                align="end"
                :side-offset="4"
                class="z-dropdown min-w-44 rounded-lg border bg-overlay p-1 shadow-popover"
              >
                <DropdownMenuItem
                  v-for="action in moreActions"
                  :key="action.id"
                  :disabled="action.disabled"
                  class="flex min-h-11 md:min-h-8 cursor-pointer items-center rounded-sm px-2 text-base md:text-sm outline-none data-[highlighted]:bg-selected"
                  :class="action.danger ? 'text-danger' : 'text-primary'"
                  @select="action.run"
                >
                  {{ action.label }}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenuRoot>
        </div>
      </div>
    </form>
  </div>
  <RekaModal :isOpen="needsScopeDecision" @update:isOpen="onScopeModalOpen">
    <template #title>Edit recurring task</template>
    <template #description> Choose how this edit should be applied. </template>
    <template #content>
      <div class="mt-2 grid gap-2">
        <button
          type="button"
          class="min-h-11 md:min-h-8 rounded-md bg-accent px-4 text-base md:text-sm text-on-accent transition-colors hover:bg-accent-hover"
          @click="scopeHere('thisOccurrence')"
        >
          Update this occurrence
        </button>
        <button
          type="button"
          class="min-h-11 md:min-h-8 rounded-md border px-4 text-base md:text-sm text-primary transition-colors hover:bg-selected"
          @click="scopeHere('thisAndAllNext')"
        >
          Update this + all next
        </button>
      </div>
    </template>
  </RekaModal>
  <TaskShareSheet
    v-if="showShare"
    v-model:isOpen="isShareSheetOpen"
    :task-id="taskId"
    :is-public="taskById?.isPublic === true"
    :public-token="taskById?.publicToken"
  />
  <PopoverRoot :open="menu === 'date'" @update:open="(open) => onMenuOpen('date', open)">
    <PopoverTrigger class="hidden" tabindex="-1" aria-hidden="true" />
    <PopoverPortal>
      <PopoverContent
        align="end"
        :side-offset="8"
        :reference="dateAnchor ?? undefined"
        class="z-dropdown w-[360px] rounded-lg border bg-overlay p-3 text-primary shadow-popover outline-none"
      >
        <TickDateCard
          v-if="menu === 'date'"
          :fields="fields"
          :initial-page="datePage"
          :clock="clock()"
          @command="onMenuCommand"
          @close="menu = null"
        />
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<script lang="ts" setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { compact, filter, find, flatMap, get, map, trim } from 'lodash'
import { ArrowLeftRight, Calendar, Camera, Check, ChevronLeft, Ellipsis, Flag, Plus, Repeat, X } from 'lucide-vue-next'
import { getUserTimezone } from '@karine/datetime'
import { Priority, TaskStatus } from '@karine/types'
import { composerDueChip } from '@karine/task-logic/composer'
import { planTickMenu, readTaskFields, type TickDatePage, type TickFieldCommand } from '@karine/task-logic/tick-menu'
import { computeDateContext, getPriorityTextClass, isOverdue as checkIsOverdue } from '@karine/task-logic/pipeline'
import { getRecurrenceDisplayText } from '@karine/recurrence/display'
import DescriptionField from '@/components/forms/DescriptionField.vue'
import TagComponent from '@/components/tags/TagComponent.vue'
import ButtonIcon from '@/components/atoms/ButtonIcon.vue'
import GoogleGlyph from '@/components/atoms/GoogleGlyph.vue'
import Switch from '@/components/atoms/Switch.vue'
import { rememberImageViewerInvoker } from '@/composables/useImageViewerOverlay'
import {
  taskEditCropImageOrder,
  type TaskEditImageRegistry,
  type TaskEditImageRegistryEntry,
} from '@/logic/taskEditImageViewer'
import TaskEditImageUrlSource from '@/components/tasks/TaskEditImageUrlSource.vue'
import TickDateCard from '@/components/tasks/TickDateCard.vue'
import TickListCard from '@/components/tasks/TickListCard.vue'
import TickPriorityFlags from '@/components/tasks/TickPriorityFlags.vue'
import TickTagCard from '@/components/tasks/TickTagCard.vue'
import { toSubtaskRows, type SubtaskRow } from '@karine/task-logic/web-list'
import { useChildTasks, useCreateWebSubtask, useUpdateTask } from '@/hooks/task.hooks'
import { useTaskEditPage } from '@/hooks/useTaskEditPage'
import { useTeams } from '@/hooks/team.hooks'
import { useTags } from '@/hooks/tag.hooks'
import { useSwipe } from '@vueuse/core'
import PlaceTaskPicker from './PlaceTaskPicker.vue'
import TaskShareSheet from './TaskShareSheet.vue'
import TaskReminders from './TaskReminders.vue'
import TaskHabitThread from './TaskHabitThread.vue'
import RekaModal from '@/components/atoms/RekaModal.vue'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
  PopoverContent,
  PopoverPortal,
  PopoverRoot,
  PopoverTrigger,
} from 'reka-ui'

const {
  form,
  taskById,
  isLoadingTaskById,
  taskId,
  chromePlan,
  showShare,
  isPlacing,
  needsScopeDecision,
  isUploadingImage,
  displayImageUrl,
  canExportImage,
  imageStorageId,
  baseTaskId,
  attachments,
  save,
  onFieldBlur,
  scope,
  discardRecurrence,
  applyTickCommand,
  openTaskImage: openTaskImageFromHost,
  close,
  place,
  selectImageFromInput,
  removeImage,
  hasDueDate,
  myDone,
  archive,
  complete,
  remove,
  unarchive,
  pause,
  resume,
  toggleMyDone,
  isPausePending,
  isResumePending,
  isMyDonePending,
} = useTaskEditPage()

const { teams } = useTeams()
const { data: tags } = useTags()
const formValues = form.useStore((state) => state.values)

const isShareSheetOpen = ref(false)
const titleDraft = ref('')
const titleRef = ref<HTMLInputElement | null>(null)
const menu = ref<null | 'date' | 'priority' | 'list' | 'tags'>(null)
const datePage = ref<TickDatePage>('calendar')
const dateAnchor = ref<HTMLElement | null>(null)
const descriptionFieldRef = ref<{ focus: () => void } | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const route = useRoute()
const orgId = computed(() => route.params.orgId as string | undefined)
const { children: subtaskTasks } = useChildTasks(baseTaskId)
const createSubtask = useCreateWebSubtask(orgId)
const updateSubtask = useUpdateTask(orgId)
const subtaskDraftOpen = ref(false)
const subtaskDraft = ref('')
const subtaskCreateId = ref<string | null>(null)
const subtaskInputRef = ref<HTMLInputElement | null>(null)
const subtaskRows = computed(() =>
  toSubtaskRows(subtaskTasks.value ?? [], { nowMs: Date.now(), timezone: getUserTimezone() }),
)

const beginSubtask = async () => {
  if (trim(subtaskDraft.value) !== '') {
    await submitSubtask()
    return
  }
  subtaskDraftOpen.value = true
  await nextTick()
  subtaskInputRef.value?.focus()
}

const submitSubtask = async () => {
  const title = trim(subtaskDraft.value)
  const parentId = baseTaskId.value
  if (title === '' || !parentId) return
  if (!subtaskCreateId.value) subtaskCreateId.value = crypto.randomUUID()
  const createId = subtaskCreateId.value
  try {
    await createSubtask({ parentId, title, createId })
  } catch {
    return
  }
  if (subtaskCreateId.value !== createId) return
  subtaskCreateId.value = null
  subtaskDraft.value = ''
  subtaskDraftOpen.value = false
}

const toggleSubtask = (row: SubtaskRow) => {
  void updateSubtask(row.taskId, {
    status: row.completed ? TaskStatus.active : TaskStatus.completed,
  })
}

const closeComposer = () => {
  close()
}

const listChoices = computed(() =>
  compact(
    map(teams.value ?? [], (team) => {
      const id = get(team, '_id') || get(team, 'id') || ''
      if (!id) return null
      return { id, name: get(team, 'name') ?? '' }
    }),
  ),
)

const tagChoices = computed(() => tags.value ?? [])

const clock = () => ({ nowMs: Date.now(), timezone: getUserTimezone() })

const fields = computed(() =>
  readTaskFields({
    values: {
      dueDate: get(formValues.value, 'dueDate') ?? new Date(),
      dueTime: get(formValues.value, 'dueTime') ?? new Date(),
      recurrenceRrule: get(formValues.value, 'recurrenceRrule') ?? null,
      priority: get(formValues.value, 'priority') ?? Priority.Neutral,
      tagIds: get(formValues.value, 'tagIds') ?? [],
      teamId: get(formValues.value, 'teamId') ?? '',
    },
    hasDueDate: hasDueDate.value,
    clock: clock(),
  }),
)

const dueChip = computed(() =>
  composerDueChip({
    hasDueDate: hasDueDate.value,
    dueDate: get(formValues.value, 'dueDate') ?? new Date(),
    dueTime: get(formValues.value, 'dueTime') ?? new Date(),
    recurrenceRrule: get(formValues.value, 'recurrenceRrule') ?? null,
    clock: clock(),
  }),
)

watch(
  () => get(formValues.value, 'title'),
  (title) => {
    const next = title ?? ''
    if (titleDraft.value === next) return
    titleDraft.value = next
  },
  { immediate: true },
)

watch(titleDraft, (title) => {
  if (get(formValues.value, 'title') === title) return
  form.setFieldValue('title', title)
})

watch(taskId, () => {
  menu.value = null
})

const listChipLabel = computed(() => find(listChoices.value, (row) => row.id === fields.value.teamId)?.name ?? 'List')

const tagPills = computed(() => {
  const view = planTickMenu({ kind: 'pills', fields: fields.value, tags: tagChoices.value })
  return view.kind === 'pills' ? view.pills : []
})

const dateLineLabel = computed(() => {
  const label = dueChip.value.label
  const splitAt = label.lastIndexOf(' · ')
  if (!dueChip.value.recurrenceRrule || splitAt < 0) return label
  return label.slice(0, splitAt)
})

const isTaskComplete = computed(() => get(taskById.value, 'status') === TaskStatus.completed)

const dateIsOverdue = computed(() =>
  checkIsOverdue(
    {
      dueTime: dueChip.value.dueTimeMs,
      status: isTaskComplete.value ? TaskStatus.completed : TaskStatus.active,
    },
    computeDateContext(clock()),
  ),
)

const dateLineClass = computed(() => {
  if (dateIsOverdue.value) return 'text-danger'
  if (dueChip.value.dueTimeMs != null) return 'text-accent'
  return 'text-secondary'
})

const repeatLabel = computed(() => {
  const rrule = get(dueChip.value, 'recurrenceRrule')
  if (!rrule) return 'Repeat'
  return getRecurrenceDisplayText({ rrule, timezone: '', isActive: true }) || 'Repeat'
})

const priorityClass = computed(() => getPriorityTextClass(fields.value.priority))

const formChromeGroups = computed(() =>
  filter(get(chromePlan.value, 'groups'), (group) => get(group, 'id') !== 'toolbar'),
)
const hasChromeRow = (kind: string) => Boolean(find(flatMap(formChromeGroups.value, 'rows'), { kind }))
type ToolbarRow =
  | { kind: 'delegateCounts'; marked: number; total: number }
  | { kind: 'complete' | 'archive' | 'unarchive' | 'delete' }

type MoreAction = {
  id: string
  label: string
  danger?: boolean
  disabled?: boolean
  run: () => void
}

const toolbarRows = computed(
  () => (get(find(get(chromePlan.value, 'groups'), { id: 'toolbar' }), 'rows') ?? []) as ToolbarRow[],
)
const delegateCounts = computed(() => {
  const row = find(toolbarRows.value, { kind: 'delegateCounts' })
  if (!row || row.kind !== 'delegateCounts') return null
  return row
})
const showCompleteControl = computed(() => Boolean(find(toolbarRows.value, { kind: 'complete' })))
const moreActions = computed(() => {
  const actions = compact(
    map(toolbarRows.value, (row): MoreAction | null => {
      if (row.kind === 'complete') return { id: 'complete', label: 'Complete', run: () => void complete() }
      if (row.kind === 'archive') return { id: 'archive', label: 'Archive', run: () => void archive() }
      if (row.kind === 'unarchive') return { id: 'unarchive', label: 'Unarchive', run: () => void unarchive() }
      if (row.kind === 'delete') return { id: 'delete', label: 'Delete', danger: true, run: () => void remove() }
      return null
    }),
  )
  if (get(chromePlan.value, ['header', 'trailing']) === 'share') {
    actions.push({
      id: 'share',
      label: 'Share',
      run: () => {
        isShareSheetOpen.value = true
      },
    })
  }
  return actions
})
const showDetailShelf = computed(
  () =>
    hasChromeRow('teamSelector') ||
    moreActions.value.length > 0 ||
    get(chromePlan.value, ['header', 'showDiscard']) === true ||
    get(chromePlan.value, ['header', 'trailing']) === 'save',
)
const chromeBannerCopy = computed(() =>
  get(find(flatMap(formChromeGroups.value, 'rows'), { kind: 'googleSyncBanner' }), 'copy'),
)
const dueChipShowEnd = computed(
  () => get(find(flatMap(formChromeGroups.value, 'rows'), { kind: 'dueChip' }), 'showEnd') === true,
)
const dueChipShowResume = computed(
  () => get(find(flatMap(formChromeGroups.value, 'rows'), { kind: 'dueChip' }), 'showResume') === true,
)

const focusTitle = () => {
  void nextTick(() => {
    const el = titleRef.value
    if (!el) return
    const pos = titleDraft.value.length
    el.focus()
    el.setSelectionRange(pos, pos)
  })
}

const onMenuCommand = async (event: { command: TickFieldCommand; dismiss: boolean }) => {
  await applyTickCommand(event.command)
  if (event.dismiss) menu.value = null
}

const onMenuOpen = (which: 'date' | 'priority' | 'list' | 'tags', open: boolean) => {
  if (open) {
    menu.value = which
    return
  }
  if (menu.value === which) menu.value = null
}

const openDate = (page: TickDatePage, anchor: EventTarget | null) => {
  if (!(anchor instanceof HTMLElement)) return
  datePage.value = page
  dateAnchor.value = anchor
  menu.value = 'date'
}

const onTitleBlur = async () => {
  await onFieldBlur()
}

const onTitleKey = (event: KeyboardEvent) => {
  if (event.key === 'Enter' && event.shiftKey && !event.metaKey && !event.ctrlKey) {
    event.preventDefault()
    void nextTick(() => {
      descriptionFieldRef.value?.focus()
    })
    return
  }
  if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey) {
    event.preventDefault()
    titleRef.value?.blur()
  }
}

const commitSave = async () => {
  await save()
}

const onGlobalKey = (event: KeyboardEvent) => {
  const meta = event.metaKey || event.ctrlKey
  if (meta && event.key === 'Enter') {
    event.preventDefault()
    void commitSave()
    return
  }
  if (event.key !== 'Escape' || menu.value) return
  event.preventDefault()
  closeComposer()
}

onMounted(() => {
  focusTitle()
  window.addEventListener('keydown', onGlobalKey, true)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKey, true)
})

const triggerImageUpload = () => {
  fileInputRef.value?.click()
}

const taskEditImageRegistry = ref<TaskEditImageRegistry>({})

const registerTaskEditImage = (storageId: string, entry: TaskEditImageRegistryEntry | null) => {
  if (entry) {
    taskEditImageRegistry.value = { ...taskEditImageRegistry.value, [storageId]: entry }
    return
  }
  const next = { ...taskEditImageRegistry.value }
  delete next[storageId]
  taskEditImageRegistry.value = next
}

const attachmentImageRows = computed(() => filter(attachments.value ?? [], (row) => row.kind === 'image'))

const showCropInViewer = computed(() => {
  const storageId = imageStorageId.value
  if (!storageId) return false
  return taskEditCropImageOrder(attachments.value ?? [], storageId) >= 0
})

const attachmentOrderOffset = computed(() => (showCropInViewer.value ? 1 : 0))

watch(
  [imageStorageId, displayImageUrl, canExportImage, attachments],
  () => {
    const storageId = imageStorageId.value
    if (!storageId || !displayImageUrl.value) {
      if (storageId) registerTaskEditImage(storageId, null)
      return
    }
    const cropOrder = taskEditCropImageOrder(attachments.value ?? [], storageId)
    if (cropOrder < 0) {
      registerTaskEditImage(storageId, null)
      return
    }
    registerTaskEditImage(storageId, {
      url: displayImageUrl.value,
      label: 'Task image',
      order: cropOrder,
      canExport: canExportImage.value,
    })
  },
  { immediate: true },
)

const openTaskImage = (event: MouseEvent) => {
  rememberImageViewerInvoker(event.currentTarget instanceof HTMLElement ? event.currentTarget : null)
  openTaskImageFromHost(taskEditImageRegistry.value)
}

const scopeHere = (choice: 'thisOccurrence' | 'thisAndAllNext') => void scope(choice)

const discardRecurrenceHere = () => void discardRecurrence()

const onScopeModalOpen = (open: boolean) => {
  if (!open && needsScopeDecision.value) void scope(null)
}

const stopSwipePropagation = () => {}

const swipeContainerRef = ref<HTMLElement | null>(null)

const CLOSE_SWIPE_START_MAX_X = 32
const CLOSE_SWIPE_MIN_DISTANCE_X = 56
const CLOSE_SWIPE_MAX_DISTANCE_Y = 48

const { direction, lengthX, lengthY, coordsStart } = useSwipe(swipeContainerRef, {
  threshold: CLOSE_SWIPE_MIN_DISTANCE_X,
  onSwipeEnd: () => {
    const startsFromEdge = coordsStart.x <= CLOSE_SWIPE_START_MAX_X
    const isHorizontalEnough = Math.abs(lengthY.value) <= CLOSE_SWIPE_MAX_DISTANCE_Y
    const swipedRight = direction.value === 'right' && Math.abs(lengthX.value) >= CLOSE_SWIPE_MIN_DISTANCE_X
    if (startsFromEdge && isHorizontalEnough && swipedRight) closeComposer()
  },
})

const handleToggleMyDone = async () => {
  await toggleMyDone(!myDone.value)
}
</script>
