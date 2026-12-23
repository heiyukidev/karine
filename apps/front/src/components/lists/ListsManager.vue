<!--
  The Lists manager in Settings → Lists: rename, archive and restore, Collection, share. Create and delete stay in
  the sidebar.
-->
<template>
  <div>
    <div
      v-if="mutationError"
      class="mb-4 rounded-lg bg-danger/15 border border-danger/50 px-4 py-3 text-base md:text-sm text-danger flex items-center gap-2"
    >
      <CircleAlert :size="16" class="shrink-0" />
      <span class="flex-1">{{ mutationError }}</span>
      <button
        aria-label="Dismiss"
        class="ml-auto text-danger hover:text-danger min-h-11 min-w-11 flex items-center justify-center"
        type="button"
        @click="mutationError = null"
      >
        <X :size="16" />
      </button>
    </div>

    <div v-if="isPending" class="flex items-center justify-center py-12">
      <LoaderCircle :size="20" class="animate-spin text-tertiary" />
    </div>

    <template v-else>
      <section class="mb-8">
        <h2 class="text-base font-semibold text-primary mb-3">Active lists</h2>
        <div
          v-if="size(teamSections.activeTeams) === 0"
          class="rounded-lg border border-subtle px-4 py-6 text-center text-sm font-medium text-secondary"
        >
          No active lists.
        </div>
        <div v-else class="space-y-4">
          <div
            v-for="team in teamSections.activeTeams"
            :key="getTeamId(team)"
            class="rounded-lg border border-subtle overflow-hidden"
          >
            <div class="flex flex-wrap items-center gap-3 px-4 py-3">
              <div class="flex-1 basis-40 min-w-0">
                <div
                  v-if="editingTeamId === getTeamId(team)"
                  class="flex flex-col wide:flex-row wide:items-center gap-2"
                >
                  <input
                    v-model="editingName"
                    type="text"
                    class="w-full min-w-0 flex-1 bg-hover rounded-md text-base md:text-sm text-primary px-3 min-h-11 md:min-h-8 placeholder:text-tertiary focus:outline-none focus:ring-2 focus:ring-focus/60"
                  />
                  <div class="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      :disabled="isMutating"
                      class="inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md bg-accent text-on-accent text-sm font-medium hover:bg-accent-hover transition-colors disabled:opacity-50 disabled:pointer-events-none"
                      type="button"
                      @click="saveEdit(getTeamId(team))"
                    >
                      <Save :size="14" />
                      <span>Save</span>
                    </button>
                    <button
                      class="inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md border text-primary text-sm font-medium hover:bg-hover transition-colors"
                      type="button"
                      @click="cancelEdit"
                    >
                      <span>Cancel</span>
                    </button>
                  </div>
                </div>
                <div v-else class="flex items-center gap-2 flex-wrap">
                  <span class="text-base md:text-sm text-primary break-words min-w-0">{{ team.name }}</span>
                  <span
                    v-if="team.isDeletable === false"
                    class="inline-flex items-center px-2 py-0.5 rounded-sm text-xs font-medium bg-active text-secondary"
                  >
                    Default
                  </span>
                  <span
                    v-if="isCollectionList(team) && !canChangeListKind(team, me?._id)"
                    class="inline-flex items-center px-2 py-0.5 rounded-sm text-xs font-medium bg-active text-secondary"
                  >
                    Collection
                  </span>
                </div>
              </div>
              <div
                v-if="editingTeamId !== getTeamId(team)"
                class="flex min-w-0 max-w-full flex-wrap items-center gap-2"
              >
                <button
                  v-if="canChangeListKind(team, me?._id)"
                  :aria-checked="isCollectionList(team)"
                  :disabled="isMutating"
                  class="inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md border text-sm font-medium hover:bg-hover transition-colors disabled:opacity-50 disabled:pointer-events-none"
                  :class="isCollectionList(team) ? 'bg-active text-primary' : 'text-secondary'"
                  role="switch"
                  title="A Collection holds items, not work. Its tasks stay out of Reviews."
                  type="button"
                  @click="toggleCollection(team)"
                >
                  <Library :size="14" />
                  <span>Collection</span>
                </button>
                <button
                  v-if="isOwnedTeam(getTeamId(team))"
                  class="inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md border text-primary text-sm font-medium hover:bg-hover transition-colors"
                  type="button"
                  @click="openShareSheet(team)"
                >
                  <Share2 :size="14" />
                  <span>Share</span>
                </button>
                <button
                  class="inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md border text-primary text-sm font-medium hover:bg-hover transition-colors"
                  type="button"
                  @click="startEdit(team)"
                >
                  <Pencil :size="14" />
                  <span>Edit</span>
                </button>
                <button
                  v-if="team.isDeletable === true"
                  :disabled="isMutating"
                  class="inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md border text-danger text-sm font-medium hover:bg-danger/15 transition-colors disabled:opacity-50 disabled:pointer-events-none"
                  type="button"
                  @click="handleArchive(team)"
                >
                  <Archive :size="14" />
                  <span>Archive</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section v-if="size(teamSections.archivedTeams) > 0" class="mb-8">
        <h2 class="text-base font-semibold text-primary mb-3">Archived lists</h2>
        <div class="space-y-4">
          <div
            v-for="team in teamSections.archivedTeams"
            :key="getTeamId(team)"
            class="rounded-lg border border-subtle overflow-hidden"
          >
            <div class="flex flex-wrap items-center gap-3 px-4 py-3">
              <div class="flex-1 basis-40 min-w-0">
                <span class="text-base md:text-sm text-tertiary break-words">{{ team.name }}</span>
              </div>
              <button
                :disabled="isMutating"
                class="inline-flex items-center gap-1.5 px-3 min-h-11 md:min-h-8 rounded-md border text-primary text-sm font-medium hover:bg-hover transition-colors shrink-0 disabled:opacity-50 disabled:pointer-events-none"
                type="button"
                @click="handleRestore(getTeamId(team))"
              >
                <Undo2 :size="14" />
                <span>Restore</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </template>

    <ListShareSheet
      v-if="shareTeamId"
      v-model:is-open="isShareOpen"
      :team-id="shareTeamId"
      :list-name="shareListName"
    />
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue'
import { Archive, CircleAlert, Library, LoaderCircle, Pencil, Save, Share2, Undo2, X } from 'lucide-vue-next'
import { get, map, partition, size, sortBy } from 'lodash'
import { canChangeListKind, isCollectionList } from '@karine/task-logic/list-kind'
import { presentConfirm } from '@/composables/useConfirmDialog'
import { useMe } from '@/hooks/me.hooks'
import { useAllTeams, useArchiveTeam, useUnarchiveTeam, useUpdateTeam } from '@/hooks/team.hooks'
import { useOwnedTeams } from '@/hooks/listSharing.hooks'
import ListShareSheet from '@/components/lists/ListShareSheet.vue'
import { notify } from '@/lib/toast'
import { createManageSaveChrome } from '@karine/task-logic/manage-save-chrome'
import type { Team } from '@/types/Team'

const props = defineProps<{ orgId: string }>()
const orgId = computed(() => props.orgId)

const mutationError = ref<string | null>(null)
const editingTeamId = ref<string | null>(null)
const editingName = ref('')
const isMutating = ref(false)

const me = useMe()
const { teams: allTeams, isPending } = useAllTeams(orgId)
const { ownedTeams } = useOwnedTeams(orgId)

// Nothing to leave: the manager stays where it is after a rename.
const manageSaveChrome = createManageSaveChrome({
  present: { alert: (title, message) => notify({ title, text: message, type: 'error' }), navigate: () => {} },
})

const shareTeamId = ref<string | null>(null)
const shareListName = ref('')
const isShareOpen = ref(false)

const ownedTeamIds = computed(() => new Set(map(ownedTeams.value, '_id')))

const isOwnedTeam = (teamId: string) => ownedTeamIds.value.has(teamId)

const openShareSheet = (team: Team) => {
  shareTeamId.value = getTeamId(team)
  shareListName.value = team.name
  isShareOpen.value = true
}

const updateTeam = useUpdateTeam()
const archiveTeam = useArchiveTeam()
const unarchiveTeam = useUnarchiveTeam()

const teamSections = computed(() => {
  const [activeTeams, archivedTeams] = partition(allTeams.value, (t) => t.isActive !== false)
  return {
    activeTeams: sortBy(activeTeams, 'name'),
    archivedTeams: sortBy(archivedTeams, 'name'),
  }
})

function getTeamId(team: Team) {
  return get(team, '_id') || get(team, 'id') || ''
}

function startEdit(team: Team) {
  editingTeamId.value = getTeamId(team)
  editingName.value = team.name
}

const EMPTY_NAME_ERROR = 'List name cannot be empty.'

function cancelEdit() {
  editingTeamId.value = null
  editingName.value = ''
  if (mutationError.value === EMPTY_NAME_ERROR) mutationError.value = null
}

async function saveEdit(teamId: string) {
  if (!editingName.value.trim()) {
    mutationError.value = EMPTY_NAME_ERROR
    return
  }
  if (isMutating.value) return
  isMutating.value = true
  mutationError.value = null
  try {
    const result = await manageSaveChrome.save({
      entity: 'list',
      mode: 'edit',
      orgId: orgId.value,
      name: editingName.value,
      listId: teamId,
      write: ({ name, listId }) => updateTeam(listId, { name }),
    })
    if (result.kind === 'done') cancelEdit()
  } finally {
    isMutating.value = false
  }
}

async function toggleCollection(team: Team) {
  if (isMutating.value) return
  isMutating.value = true
  mutationError.value = null
  try {
    await updateTeam(getTeamId(team), { kind: isCollectionList(team) ? 'tasks' : 'collection' })
  } catch (e) {
    mutationError.value = e instanceof Error ? e.message : 'Failed to change list kind.'
  } finally {
    isMutating.value = false
  }
}

async function handleArchive(team: Team) {
  const name = team.name
  const ok = await presentConfirm({
    title: 'Archive list',
    body: `Archive "${name}"? Tasks will remain but the list won't appear in your sidebar.`,
    destructive: true,
  })
  if (!ok) return
  void doArchive(getTeamId(team))
}

async function doArchive(teamId: string) {
  if (isMutating.value) return
  isMutating.value = true
  cancelEdit()
  mutationError.value = null
  try {
    await archiveTeam(teamId)
  } catch (e) {
    mutationError.value = e instanceof Error ? e.message : 'Failed to archive list.'
  } finally {
    isMutating.value = false
  }
}

async function handleRestore(teamId: string) {
  if (isMutating.value) return
  isMutating.value = true
  mutationError.value = null
  try {
    await unarchiveTeam(teamId)
  } catch (e) {
    mutationError.value = e instanceof Error ? e.message : 'Failed to restore list.'
  } finally {
    isMutating.value = false
  }
}
</script>
