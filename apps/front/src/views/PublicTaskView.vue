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

      <div v-else-if="!task" class="max-w-md mx-auto py-16 text-center space-y-3">
        <p class="text-xl font-medium text-primary">This Task isn't available</p>
        <p class="text-base leading-relaxed text-secondary">
          The link may have expired or the task is no longer shared publicly.
        </p>
      </div>

      <article v-else class="max-w-2xl mx-auto space-y-6">
        <h1 class="text-4xl leading-tight md:text-5xl font-serif font-normal tracking-tight text-primary">
          {{ task.title }}
        </h1>

        <p v-if="dueSummary" class="text-base text-secondary">{{ dueSummary }}</p>

        <div v-if="task.tags.length > 0" class="flex flex-wrap gap-2">
          <TagComponent v-for="(tag, index) in task.tags" :key="`${tag.title}-${index}`" :tag="tag" />
        </div>

        <div
          v-if="hasDescription"
          class="markdown-prose text-base leading-relaxed text-primary"
          v-html="renderedDescription"
        />
      </article>
    </main>
  </div>
</template>

<script lang="ts" setup>
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { trim } from 'lodash'
import TagComponent from '@/components/tags/TagComponent.vue'
import { formatTaskDueSummary, computeDateContext } from '@karine/task-logic/pipeline'
import { getUserTimezone } from '@karine/datetime'
import { renderMarkdown } from '@/logic/markdown'
import { usePublicTaskByToken } from '@/hooks/taskPublicLink.hooks'

const route = useRoute()
const token = computed(() => route.params.token as string | undefined)

const { task, isPending } = usePublicTaskByToken(token)

const dateContext = computed(() => computeDateContext({ nowMs: Date.now(), timezone: getUserTimezone() }))

const dueSummary = computed(() => {
  if (!task.value) return ''
  return formatTaskDueSummary(task.value, dateContext.value)
})

const hasDescription = computed(() => trim(task.value?.description ?? '').length > 0)

const renderedDescription = computed(() => renderMarkdown(task.value?.description ?? ''))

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
  () => task.value?.title,
  (title) => {
    document.title = title ? `${title} · Karine` : 'Karine'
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
