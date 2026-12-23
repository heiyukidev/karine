<template>
  <section aria-labelledby="review-section-heading">
    <div class="mx-4 my-2 border-t border-subtle" />
    <div class="pl-5 pr-3 pb-1 pt-1">
      <span id="review-section-heading" class="text-xs text-tertiary">Review</span>
    </div>
    <NavRowFrame
      v-for="row in rows"
      :key="row.kind"
      :trailing="navCountTrailing(row.count)"
      :selected="row.selected"
      :enabled="!!orgId"
      menu-label="Open review"
      :data-review-kind="row.kind"
      :data-in-season="row.inSeason ? 'true' : 'false'"
      @activate="open(row.kind)"
    >
      <template #leading>
        <component :is="REVIEW_ICON[row.kind]" :size="16" :stroke-width="1.75" class="shrink-0 text-secondary" />
      </template>
      <span class="flex items-center gap-1.5 truncate" :class="row.inSeason ? 'font-medium' : ''">
        <span class="truncate">{{ row.label }}</span>
        <span v-if="row.inSeason" class="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
        <span v-if="row.inSeason" class="sr-only">, time for it now</span>
      </span>
    </NavRowFrame>
  </section>
</template>

<script lang="ts" setup>
import { computed, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CalendarClock, Moon, Sunrise } from 'lucide-vue-next'
import { REVIEW_KIND, type ReviewKind } from '@karine/types/catch-up'
import NavRowFrame from '@/components/misc/NavRowFrame.vue'
import { navCountTrailing } from '@/components/misc/navTrailing'
import { useReviewSection } from '@/hooks/review.hooks'
import { REVIEW_ROUTE, reviewKindFromSlug, reviewLocation } from '@/logic/review'

const props = defineProps<{ orgId: string | undefined }>()

const REVIEW_ICON: Record<ReviewKind, Component> = {
  [REVIEW_KIND.startTheDay]: Sunrise,
  [REVIEW_KIND.closeOut]: Moon,
  [REVIEW_KIND.weeklyReview]: CalendarClock,
}

const route = useRoute()
const router = useRouter()

const selectedKind = computed(() => (route.name === REVIEW_ROUTE ? reviewKindFromSlug(route.params.kind) : undefined))
const orgId = computed(() => props.orgId || undefined)
const rows = useReviewSection(orgId, selectedKind)

const open = (kind: ReviewKind) => {
  if (!orgId.value) return
  void router.push(reviewLocation(orgId.value, kind))
}
</script>
