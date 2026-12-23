<template>
  <div class="container max-w-none">
    <div class="grid grid-cols-5">
      <div :class="`${getListClass} border-r-0 md:border-r border-subtle`">
        <List />
      </div>
      <div :class="`${getTagClass} pb-20`" style="height: calc(100vh - 80px)">
        <router-view :key="route.params.tagId as string" />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import List from '@/components/tags/List.vue'

const route = useRoute()

const isList = computed(() => route.name === 'tags')

const getListClass = computed(() => (isList.value ? 'col-span-5 md:col-span-3' : 'hidden md:block md:col-span-3'))

const getTagClass = computed(() => (isList.value ? 'hidden md:block md:col-span-2' : 'col-span-5 md:col-span-2'))
</script>
