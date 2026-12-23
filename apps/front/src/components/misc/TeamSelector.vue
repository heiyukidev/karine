<template>
  <SelectRoot v-if="fullWidth" v-model="selectedTeamId" class="relative w-full">
    <SelectTrigger :class="[fieldTriggerClass, 'w-full gap-2']" aria-label="Choose list">
      <SelectValue placeholder="Choose list" />
      <ChevronDown class="h-4 w-4 shrink-0" />
    </SelectTrigger>

    <SelectPortal>
      <SelectContent class="bg-overlay rounded-lg border z-sticky" :side-offset="5">
        <SelectViewport class="p-2">
          <SelectItem
            v-for="team in selectableTeams"
            :key="getTeamId(team)"
            class="text-base leading-normal text-primary rounded-md flex items-center min-h-11 md:min-h-8 relative select-none px-2 py-2 data-[state=checked]:bg-accent data-[state=checked]:text-on-accent cursor-pointer"
            :value="getTeamId(team)"
          >
            <SelectItemText>
              {{ team.name }}
            </SelectItemText>
          </SelectItem>
        </SelectViewport>

        <hr class="border-line" />
        <RekaModal v-model:isOpen="isModalOpen">
          <template #trigger>
            <button
              type="button"
              class="flex w-full items-center justify-center min-h-11 md:min-h-8 px-2 py-2 text-base text-primary rounded-md data-[highlighted]:text-primary data-[highlighted]:bg-selected align-middle gap-2"
            >
              New List <Plus :size="14" class="inline-block" />
            </button>
          </template>
          <template #title>Create new list</template>
          <template #content>
            <form class="flex flex-col gap-2" @submit.prevent="handleCreateTeam">
              <TextInput label="Team name" v-model="teamName" />
              <button
                type="submit"
                class="bg-accent min-h-11 md:min-h-8 text-on-accent text-base items-center justify-center rounded-md px-4"
              >
                Create List
              </button>
            </form>
          </template>
        </RekaModal>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>

  <ComboboxRoot
    v-else
    :modelValue="selected"
    @update:modelValue="changeTeam"
    v-model:open="isDropdownOpen"
    class="relative max-w-48"
  >
    <ComboboxAnchor :class="[fieldTriggerClass, 'w-full items-center gap-1']">
      <ComboboxInput
        :class="[fieldEmbeddedClass, fieldControlClass, 'flex-1 min-w-0']"
        v-model="query"
        :placeholder="selected?.name ?? 'Choose list'"
      />
      <ComboboxTrigger as-child>
        <button
          type="button"
          class="inline-flex shrink-0 items-center justify-center text-secondary"
          aria-label="Toggle team list"
        >
          <ChevronDown class="h-4 w-4" />
        </button>
      </ComboboxTrigger>
    </ComboboxAnchor>
    <ComboboxContent class="absolute z-sticky w-full mt-1 bg-overlay overflow-hidden rounded-sm">
      <ComboboxViewport class="z-dropdown">
        <ComboboxEmpty> Nothing found. </ComboboxEmpty>

        <ComboboxItem
          v-for="team in visibleTeams"
          :key="getTeamId(team)"
          :value="team"
          class="flex items-center min-h-11 md:min-h-8 px-2 py-2 text-base text-primary cursor-pointer hover:bg-selected transition-colors duration-base"
        >
          {{ team.name }}
        </ComboboxItem>
      </ComboboxViewport>

      <hr class="border-line" />
      <RekaModal v-model:isOpen="isModalOpen">
        <template #trigger>
          <button
            type="button"
            class="flex items-center justify-center min-h-11 md:min-h-8 px-2 py-2 text-base text-primary rounded-md data-[highlighted]:text-primary data-[highlighted]:bg-selected align-middle gap-2"
          >
            New List <Plus :size="14" class="inline-block" />
          </button>
        </template>
        <template #title>Create new list</template>
        <template #content>
          <form class="flex flex-col gap-2" @submit.prevent="handleCreateTeam">
            <TextInput label="Team name" v-model="teamName" />
            <button
              type="submit"
              class="bg-accent min-h-11 md:min-h-8 text-on-accent text-base items-center justify-center rounded-md px-4"
            >
              Create List
            </button>
          </form>
        </template>
      </RekaModal>
    </ComboboxContent>
  </ComboboxRoot>
</template>

<script lang="ts" setup>
import { computed, onMounted, ref, watch, type ComputedRef } from 'vue'
import { useRoute } from 'vue-router'
import {
  ComboboxAnchor,
  ComboboxRoot,
  ComboboxInput,
  ComboboxTrigger,
  ComboboxContent,
  ComboboxItem,
  ComboboxViewport,
  ComboboxEmpty,
  SelectContent,
  SelectItem,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui'
import { ChevronDown, Plus } from 'lucide-vue-next'

import { useCreateTeam, useTeams, isOptimisticTeamId } from '@/hooks/team.hooks'
import type { Team } from '@/types/Team'
import { filter } from 'lodash'
import RekaModal from '../atoms/RekaModal.vue'
import TextInput from '../forms/TextInput.vue'
import { fieldControlClass, fieldEmbeddedClass, fieldTriggerClass } from '@/components/forms/input-classes'

const { fullWidth = false } = withDefaults(
  defineProps<{
    fullWidth?: boolean
  }>(),
  {
    fullWidth: false,
  },
)

const model = defineModel<string>({ default: '' })

const route = useRoute()

const teamName = ref('')
const query = ref('')
const isModalOpen = ref(false)
const isDropdownOpen = ref(false)

const { teams } = useTeams()

const getTeamId = (team: Team | undefined) => team?._id || team?.id || ''

const selectableTeams = computed(() => filter(teams.value, (team) => !isOptimisticTeamId(getTeamId(team))))
const visibleTeams = computed(() => selectableTeams.value)

const selectedTeamId = computed({
  get: () => model.value,
  set: (teamId: string) => {
    if (!teamId || isOptimisticTeamId(teamId)) return
    model.value = teamId
  },
})

const selected: ComputedRef<Team | undefined> = computed(() =>
  selectableTeams.value.find((team) => getTeamId(team) === model.value),
)

const changeTeam = (team: Team) => {
  const teamId = getTeamId(team)
  if (!teamId || isOptimisticTeamId(teamId) || teamId === model.value) {
    return
  }

  isDropdownOpen.value = false
  isModalOpen.value = false

  model.value = teamId
}

watch([selected, teams], () => {
  if (fullWidth) return

  query.value = selected.value?.name ?? ''
})

onMounted(() => {
  if (fullWidth || !selected.value) return

  query.value = selected.value?.name ?? ''
})

const creatTeam = useCreateTeam()

const handleCreateTeam = async () => {
  const newTeam = await creatTeam({
    name: teamName.value,
    orgId: route.params.orgId as string,
  })

  changeTeam(newTeam)
}
</script>
