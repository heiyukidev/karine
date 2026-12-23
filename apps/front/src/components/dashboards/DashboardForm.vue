<template>
  <form class="flex flex-col gap-4" @submit.prevent="submit">
    <TextInput v-model="name" label="Name" placeholder="Filter name" :autofocus="true" />
    <p v-if="showNameError" class="text-danger text-sm">Name is required</p>

    <div>
      <label class="text-base text-secondary mb-1 block">Teams</label>
      <div v-if="teams.length === 0" class="text-base text-tertiary italic py-2">Loading teams...</div>
      <div v-else class="flex flex-col gap-1 max-h-48 overflow-y-auto">
        <label
          v-for="team in teams"
          :key="team._id || team.id"
          class="flex items-center gap-2 min-h-11 md:min-h-8 px-2 py-2 rounded-sm cursor-pointer hover:bg-hover transition-colors"
        >
          <input type="checkbox" :value="team._id || team.id" v-model="selectedTeamIds" class="accent-accent w-4 h-4" />
          <span class="text-primary text-base">{{ team.name }}</span>
        </label>
      </div>
      <p v-if="showTeamError" class="text-danger text-sm mt-1">Select at least one team.</p>
    </div>

    <p v-if="submitError" class="text-danger text-sm">
      {{ submitError }}
    </p>

    <div class="flex items-center gap-3 pt-2">
      <button
        type="submit"
        :disabled="isSubmitting"
        class="bg-accent min-h-11 md:min-h-8 text-on-accent text-base items-center justify-center rounded-md px-4 disabled:opacity-50"
      >
        <LoaderCircle v-if="isSubmitting" :size="14" class="mr-1 inline-block animate-spin" />
        {{ isEdit ? 'Save' : 'Create' }}
      </button>
      <button
        type="button"
        class="text-base min-h-11 md:min-h-8 text-secondary hover:text-primary px-3 py-2 rounded-md transition-colors"
        @click="$emit('cancel')"
      >
        Cancel
      </button>
    </div>
  </form>
</template>

<script lang="ts" setup>
import { ref, computed, watch } from 'vue'
import { LoaderCircle } from 'lucide-vue-next'
import { notify } from '@/lib/toast'

import TextInput from '@/components/forms/TextInput.vue'
import { useTeams } from '@/hooks/team.hooks'
import type { Dashboard } from '@/types/Dashboard'

const props = withDefaults(
  defineProps<{
    dashboard?: Dashboard
    orgId: string
    submitFn?: (payload: { name: string; teamIds: string[] }) => Promise<void>
    inlineNameError?: boolean
  }>(),
  { inlineNameError: false },
)

defineEmits<{
  (e: 'cancel'): void
}>()

const isEdit = computed(() => !!props.dashboard)
const name = ref(props.dashboard?.name ?? '')
const selectedTeamIds = ref<string[]>(props.dashboard?.teamIds ?? [])
const showTeamError = ref(false)
const showNameError = ref(false)
const isSubmitting = ref(false)
const submitError = ref('')

const { teams: allTeams } = useTeams()
const teams = computed(() => allTeams.value.filter((t) => t.orgId === props.orgId))

watch(
  () => props.dashboard,
  (d) => {
    name.value = d?.name ?? ''
    selectedTeamIds.value = d?.teamIds ?? []
    showTeamError.value = false
    showNameError.value = false
    submitError.value = ''
  },
)

watch(selectedTeamIds, (ids) => {
  if (ids.length > 0) showTeamError.value = false
})

watch(name, (value) => {
  if (value.trim()) showNameError.value = false
})

const submit = async () => {
  if (!name.value.trim()) {
    notify({ title: 'Name is required', type: 'error' })
    showNameError.value = props.inlineNameError
    return
  }
  showNameError.value = false
  if (selectedTeamIds.value.length === 0) {
    showTeamError.value = true
    return
  }

  isSubmitting.value = true
  submitError.value = ''
  try {
    await props.submitFn?.({
      name: name.value.trim(),
      teamIds: [...selectedTeamIds.value],
    })
  } catch (error: unknown) {
    submitError.value = error instanceof Error ? error.message : 'Something went wrong'
  } finally {
    isSubmitting.value = false
  }
}
</script>
