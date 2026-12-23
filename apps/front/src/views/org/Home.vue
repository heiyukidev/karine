<template>
  <div class="flex flex-col items-center justify-center min-h-full px-4 py-12">
    <div class="w-full max-w-2xl flex flex-col items-center gap-8" :aria-busy="nextUpLoading">
      <NextUpLine
        v-if="nextUp"
        :key="nextUp.task._id"
        :title="nextUp.task.title"
        :reason="nextUp.reason"
        @open="openNextUp"
        @done="completeNextUp(nextUp.task._id)"
      />
      <div v-else-if="nextUpLoading" class="w-full border border-transparent py-1" aria-hidden="true">
        <div class="min-h-11 md:min-h-8" />
      </div>
      <div v-else class="flex flex-col items-center gap-4 text-center">
        <img src="/img/logo-small.png" alt="Karine" class="w-16 h-16 opacity-90" />
        <h1 class="text-4xl leading-tight font-serif font-normal tracking-tight text-primary">
          What&apos;s on your mind?
        </h1>
        <p class="text-base leading-relaxed text-secondary">Capture a task.</p>
      </div>

      <form class="w-full" @submit.prevent="handleSubmit">
        <div class="flex items-center gap-2 w-full bg-card border rounded-lg px-4 py-2 shadow-knob">
          <input
            ref="inputRef"
            v-model="draft"
            type="text"
            placeholder="Add a task…"
            :disabled="isSubmitting || !inboxReady"
            class="flex-1 bg-transparent border-0 py-3 text-base text-primary placeholder-fg-tertiary focus:outline-none disabled:opacity-50"
            @keydown.enter.exact.prevent="handleSubmit"
          />
          <button
            type="submit"
            :disabled="!canSubmit || isSubmitting || !inboxReady"
            class="min-h-11 min-w-11 md:min-h-8 md:min-w-8 flex items-center justify-center rounded-full bg-accent hover:bg-accent/80 text-on-accent disabled:opacity-40 shrink-0"
          >
            <Loader2 v-if="isSubmitting" :size="18" class="animate-spin" />
            <ArrowUp v-else :size="18" />
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { find, get, trim } from 'lodash'
import { ArrowUp, Loader2 } from 'lucide-vue-next'
import { notify } from '@/lib/toast'
import NextUpLine from '@/components/home/NextUpLine.vue'
import { useNextUp } from '@/hooks/useNextUp'
import { useTaskWriteTransport } from '@/hooks/useTaskWriteTransport'
import { useTags } from '@/hooks/tag.hooks'
import { useTeams } from '@/hooks/team.hooks'
import { createdTaskComposerLocation } from '@/logic/taskEditRoutes'
import { createTitleOnlyTaskChrome, type TitleOnlyCreatePresent } from '@/logic/titleOnlyCreateChrome'
import { getUserTimezone } from '@karine/datetime'
import { TagStatus } from '@karine/types'

const route = useRoute()
const router = useRouter()
const { teams } = useTeams()
const { data: tagsData } = useTags({ status: TagStatus.active })
const writes = useTaskWriteTransport(computed(() => route.params.orgId as string | undefined))

const draft = ref('')
const isSubmitting = ref(false)
const inputRef = ref<HTMLInputElement | null>(null)

const orgId = computed(() => route.params.orgId as string)
const inboxTeamId = computed(() => {
  const inbox = find(teams.value, (team) => get(team, 'isDeletable') === false && team.orgId === orgId.value)
  return inbox?._id || inbox?.id || ''
})

const { nextUp, isLoading: nextUpLoading, complete: completeNextUp } = useNextUp(orgId)

const openNextUp = () => {
  const task = nextUp.value?.task
  if (!task) return
  void router.push(createdTaskComposerLocation({ orgId: orgId.value, taskId: task._id, teamId: task.teamId }))
}

const inboxReady = computed(() => inboxTeamId.value !== '')
const inboxTagCatalog = computed(() => tagsData.value ?? [])
const canSubmit = computed(() => inboxReady.value && trim(draft.value).length > 0)

const titleOnlyCreatePresent: TitleOnlyCreatePresent = {
  alert: (title, message) => notify({ title, text: message, type: 'error' }),
  toast: (message) => notify({ title: 'Success', text: message, type: 'success' }),
}

const titleOnlyCreateChrome = createTitleOnlyTaskChrome({
  create: (input) => writes.createTitleOnly(input),
  present: titleOnlyCreatePresent,
  onCreated: ({ id }) => {
    void router.push(createdTaskComposerLocation({ orgId: orgId.value, taskId: id }))
  },
})

const handleSubmit = async () => {
  if (!canSubmit.value || isSubmitting.value) return
  isSubmitting.value = true
  try {
    const result = await titleOnlyCreateChrome.submit({
      title: draft.value,
      teamId: inboxTeamId.value,
      tagCatalog: inboxTagCatalog.value,
      parseOptions: { now: Date.now(), timezone: getUserTimezone() },
    })
    if (result.kind !== 'done') return
    draft.value = ''
    inputRef.value?.focus()
  } finally {
    isSubmitting.value = false
  }
}
</script>
