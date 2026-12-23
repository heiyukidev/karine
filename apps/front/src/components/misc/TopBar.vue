<template>
  <div class="flex flex-0 bg-app border-b border-subtle h-12">
    <!-- logo -->
    <img @click="goToHome()" class="logo cursor-pointer" src="/img/logo-small.png" alt="Logo" />

    <!-- team selector (only on team pages) -->
    <TeamSelector v-if="isTeamPage" v-model="selectedTeamId" />

    <!-- search input
    <div class="flex-1 min-w-0 hidden md:block">
      <SearchInput
        id="search"
        v-model:value="title"
        placeholder="Search ..."
        class="h-12 rounded-lg p-5 text-primary bg-hover"
      />
    </div>
    -->
  </div>
</template>

<script lang="ts" setup>
import { ref, type Ref, watch, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import TeamSelector from '@/components/misc/TeamSelector.vue'
import { useTasksFilters } from '@/hooks/useTasksFilters'
import { useTagsStore } from '@/store/tags'
import { useTeams } from '@/hooks/team.hooks'

const route = useRoute()
const router = useRouter()

const { teams } = useTeams()

const isTeamPage = computed(() => !!route.params.teamId)

const selectedTeamId = ref((route.params.teamId as string) || '')

// Sync selectedTeamId when route changes (e.g. navigating from dashboard to a team)
watch(
  () => route.params.teamId,
  (newTeamId) => {
    if (newTeamId) {
      selectedTeamId.value = newTeamId as string
    }
  },
)

watch([selectedTeamId], () => {
  if (!selectedTeamId.value || selectedTeamId.value === route.params.teamId) {
    return
  }

  router.push({
    name: 'tasks',
    params: {
      teamId: selectedTeamId.value,
    },
  })
})

const tasksFilters = useTasksFilters()
const tagsStore = useTagsStore()

const goToHome = () => {
  const orgId =
    (route.params.orgId as string) || teams.value.find((t) => !t.isDeletable)?.orgId || teams.value[0]?.orgId || ''
  if (orgId) {
    router.push({ name: 'org-home', params: { orgId } })
  }
}

const title: Ref<string> = ref<string>('')

watch(
  () => title.value,
  () => {
    if (
      route.name === 'tasks' ||
      route.name === 'edit-task' ||
      route.name === 'dashboard' ||
      route.name === 'dashboard-edit-task'
    ) {
      tasksFilters.title.value = title.value
    } else if (route.name === 'tags' || route.name === 'edit-tag') {
      tagsStore.updateTagsFilters({
        title: title.value,
      })
    }
  },
)
</script>

<style lang="scss" scoped>
.logo {
  display: inline-block;
  @apply w-12;
  @apply h-11;
  @apply p-2;
  @apply md:w-14;
  @apply md:h-12;
  @apply md:p-3;
}
</style>
