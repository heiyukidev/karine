<template>
  <div class="w-full max-w-2xl mx-auto px-4 py-6">
    <h1 class="text-4xl font-serif font-normal tracking-tight text-primary mb-6">{{ title }}</h1>
    <ReviewStack v-if="cardKind && orgId" :key="cardKind" :kind="cardKind" :org-id="orgId" />
    <WeeklyReviewStack v-else-if="kind === REVIEW_KIND.weeklyReview && orgId" :org-id="orgId" />
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { REVIEW_KIND } from '@karine/types/catch-up'
import ReviewStack from '@/components/review/ReviewStack.vue'
import WeeklyReviewStack from '@/components/review/WeeklyReviewStack.vue'
import { REVIEW_KIND_LABEL, isReviewCardKind, reviewKindFromSlug } from '@/logic/review'

const route = useRoute()

const orgId = computed(() => (route.params.orgId as string | undefined) || undefined)
const kind = computed(() => reviewKindFromSlug(route.params.kind))
const cardKind = computed(() => (kind.value && isReviewCardKind(kind.value) ? kind.value : undefined))
const title = computed(() => (kind.value ? REVIEW_KIND_LABEL[kind.value] : 'Review'))
</script>
