<template>
  <div class="min-h-screen bg-app text-primary">
    <header class="px-4 py-6 md:px-8">
      <router-link to="/" class="inline-flex items-center gap-2 min-h-11">
        <img src="/img/logo.png" alt="Karine" class="h-8 w-auto" />
      </router-link>
    </header>

    <main class="px-4 pb-12 md:px-8">
      <div v-if="isPending" class="max-w-2xl mx-auto py-16 text-center">
        <p class="text-base text-secondary">Loading…</p>
      </div>

      <div v-else-if="!list" class="max-w-md mx-auto py-16 text-center space-y-3">
        <p class="text-xl font-medium text-primary">This List isn't available</p>
        <p class="text-base leading-relaxed text-secondary">
          The link may have expired or the list is no longer shared publicly.
        </p>
      </div>

      <article v-else class="max-w-2xl mx-auto space-y-8">
        <header class="space-y-2">
          <h1 class="text-4xl leading-tight md:text-5xl font-serif font-normal tracking-tight text-primary">
            {{ list.name }}
          </h1>
          <p class="text-base text-secondary">{{ taskCountLabel }}</p>
        </header>

        <div v-if="list.tasks.length === 0" class="rounded-lg border bg-card px-4 py-8 text-center">
          <p class="text-base text-secondary">No active tasks on this list.</p>
        </div>

        <section v-else class="space-y-4">
          <article
            v-for="(task, index) in list.tasks"
            :key="`${task.title}-${index}`"
            class="rounded-lg border bg-card px-4 py-4 space-y-3"
          >
            <h2 class="text-xl font-semibold text-primary">{{ task.title }}</h2>

            <p v-if="dueSummaryFor(task)" class="text-base text-secondary">{{ dueSummaryFor(task) }}</p>

            <div v-if="task.tags.length > 0" class="flex flex-wrap gap-2">
              <TagComponent v-for="(tag, tagIndex) in task.tags" :key="`${tag.title}-${tagIndex}`" :tag="tag" />
            </div>

            <div
              v-if="hasDescription(task)"
              class="markdown-prose text-base leading-relaxed text-primary"
              v-html="renderedDescription(task)"
            />
          </article>
        </section>
      </article>
    </main>
  </div>
</template>

<script lang="ts" setup>
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { size, trim } from 'lodash'
import TagComponent from '@/components/tags/TagComponent.vue'
import { formatTaskDueSummary, computeDateContext } from '@karine/task-logic/pipeline'
import { getUserTimezone } from '@karine/datetime'
import { renderMarkdown } from '@/logic/markdown'
import { usePublicListByToken } from '@/hooks/listPublicLink.hooks'
import type { PublicTaskView } from '@/hooks/taskPublicLink.hooks'

const route = useRoute()
const token = computed(() => route.params.token as string | undefined)

const { list, isPending } = usePublicListByToken(token)

const dateContext = computed(() => computeDateContext({ nowMs: Date.now(), timezone: getUserTimezone() }))

const taskCountLabel = computed(() => {
  const count = size(list.value?.tasks ?? [])
  return count === 1 ? '1 active task' : `${count} active tasks`
})

const dueSummaryFor = (task: PublicTaskView) => formatTaskDueSummary(task, dateContext.value)

const hasDescription = (task: PublicTaskView) => trim(task.description ?? '').length > 0

const renderedDescription = (task: PublicTaskView) => renderMarkdown(task.description ?? '')

let previousDocumentTitle: string | undefined
let robotsMeta: HTMLMetaElement | null = null

const ensureRobotsMeta = () => {
  robotsMeta = document.querySelector('meta[name="robots"]')
  if (!robotsMeta) {
    robotsMeta = document.createElement('meta')
    robotsMeta.setAttribute('name', 'robots')
    document.head.appendChild(robotsMeta)
  }
  robotsMeta.setAttribute('content', 'noindex, nofollow')
}

onMounted(() => {
  previousDocumentTitle = document.title
  ensureRobotsMeta()
})

watch(
  () => list.value?.name,
  (name) => {
    document.title = name ? `${name} · Karine` : 'Karine'
  },
  { immediate: true },
)

onUnmounted(() => {
  if (previousDocumentTitle !== undefined) {
    document.title = previousDocumentTitle
  }
  if (robotsMeta?.parentNode) {
    robotsMeta.parentNode.removeChild(robotsMeta)
  }
})
</script>
