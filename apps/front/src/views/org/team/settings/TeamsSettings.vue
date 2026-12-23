<template>
  <div class="max-w-2xl mx-auto px-4 py-6">
    <h1 class="text-3xl font-serif font-normal tracking-tight text-primary mb-1">Lists</h1>
    <p class="text-base md:text-sm leading-relaxed text-secondary mb-6">
      Manage your lists — rename, archive, or mark one as a Collection.
    </p>
    <ListsManager :org-id="orgId" />
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import ListsManager from '@/components/lists/ListsManager.vue'

const route = useRoute()
const orgId = computed(() => route.params.orgId as string)
</script>
