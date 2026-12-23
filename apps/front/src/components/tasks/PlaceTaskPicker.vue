<template>
  <div class="space-y-3">
    <div class="grid gap-2">
      <label class="text-sm text-secondary" for="place-org">Organization</label>
      <SelectRoot v-model="selectedOrgId">
        <SelectTrigger id="place-org" :class="[fieldTriggerClass, 'w-full gap-2']" aria-label="Choose organization">
          <SelectValue placeholder="Choose organization" />
          <ChevronDown class="h-4 w-4 shrink-0" />
        </SelectTrigger>
        <SelectPortal>
          <SelectContent class="bg-overlay rounded-lg border z-dropdown" :side-offset="5">
            <SelectViewport class="p-2">
              <SelectItem
                v-for="org in orgs"
                :key="org._id"
                class="text-base leading-normal text-primary rounded-md flex items-center min-h-11 md:min-h-8 relative select-none px-2 py-2 data-[state=checked]:bg-accent data-[state=checked]:text-on-accent cursor-pointer"
                :value="org._id"
              >
                <SelectItemText>{{ org.name }}</SelectItemText>
              </SelectItem>
            </SelectViewport>
          </SelectContent>
        </SelectPortal>
      </SelectRoot>
    </div>

    <div class="grid gap-2">
      <label class="text-sm text-secondary" for="place-list">List</label>
      <SelectRoot v-model="selectedTeamId" :disabled="!selectedOrgId || teamsForOrg.length === 0">
        <SelectTrigger
          id="place-list"
          :class="[fieldTriggerClass, 'w-full gap-2', !selectedOrgId ? 'opacity-50' : '']"
          aria-label="Choose list"
        >
          <SelectValue placeholder="Choose list" />
          <ChevronDown class="h-4 w-4 shrink-0" />
        </SelectTrigger>
        <SelectPortal>
          <SelectContent class="bg-overlay rounded-lg border z-dropdown" :side-offset="5">
            <SelectViewport class="p-2">
              <SelectItem
                v-for="team in teamsForOrg"
                :key="team._id"
                class="text-base leading-normal text-primary rounded-md flex items-center min-h-11 md:min-h-8 relative select-none px-2 py-2 data-[state=checked]:bg-accent data-[state=checked]:text-on-accent cursor-pointer"
                :value="team._id"
              >
                <SelectItemText>{{ team.name }}</SelectItemText>
              </SelectItem>
            </SelectViewport>
          </SelectContent>
        </SelectPortal>
      </SelectRoot>
    </div>

    <button
      type="button"
      class="w-full min-h-11 rounded-md bg-accent text-on-accent text-base hover:bg-accent/90 disabled:opacity-50"
      :disabled="!selectedTeamId || isPlacing"
      @click="handlePlace"
    >
      Place on list
    </button>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { filter, find, flatMap, head, map } from 'lodash'
import { ChevronDown } from 'lucide-vue-next'
import { resolvePlaceChromeView } from '@karine/task-logic/place-chrome'
import {
  SelectContent,
  SelectItem,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
} from 'reka-ui'
import { fieldTriggerClass } from '@/components/forms/input-classes'
import { useOrgs } from '@/hooks/orgs.hooks'
import { useTeams } from '@/hooks/team.hooks'

const props = defineProps<{
  taskId: string
  isPlacing?: boolean
}>()

const emit = defineEmits<{
  (event: 'place', teamId: string): void
}>()

const { orgs: allOrgs } = useOrgs()
/** Orgs a Task can be placed in: only those Convex has given an id. */
const orgs = computed(() => flatMap(allOrgs.value, (org) => (org._id ? [{ _id: org._id, name: org.name }] : [])))
const { teams } = useTeams()

const selectedOrgId = ref('')
const selectedTeamId = ref('')

const orgGroups = computed(
  () =>
    resolvePlaceChromeView({
      teams: map(
        filter(teams.value, (team) => team.isActive !== false),
        (team) => ({
          _id: team._id || team.id || '',
          name: team.name,
          orgId: team.orgId,
        }),
      ),
    }).orgGroups,
)

const teamsForOrg = computed(() => find(orgGroups.value, (group) => group.orgId === selectedOrgId.value)?.teams ?? [])

watch(
  orgs,
  (nextOrgs) => {
    const firstOrg = head(nextOrgs)
    if (!selectedOrgId.value && firstOrg) {
      selectedOrgId.value = firstOrg._id
    }
  },
  { immediate: true },
)

watch(selectedOrgId, () => {
  selectedTeamId.value = ''
  const firstTeam = head(teamsForOrg.value)
  if (firstTeam) {
    selectedTeamId.value = firstTeam._id
  }
})

const handlePlace = () => {
  if (!selectedTeamId.value || props.isPlacing) return
  emit('place', selectedTeamId.value)
}
</script>
