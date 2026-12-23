<template>
  <section class="flex">
    <div class="flex-none m-auto">
      <div class="md:p-32">
        <img class="max-w-xs m-auto mb-10" src="/img/logo.png" alt="Logo" />
        <div class="flex justify-center">
          <SignUp :signInUrl="signInUrl" :afterSignUpUrl="redirectUrl" :appearance="clerkAppearance" />
        </div>
      </div>
    </div>
    <div class="hidden md:block flex-grow background"></div>
  </section>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { SignUp } from '@clerk/vue'
import { useClerkAppearance } from '@/lib/clerk-appearance'

const clerkAppearance = useClerkAppearance()

const route = useRoute()

const redirectUrl = computed(() => {
  const redirectTo = route.query.redirect_to as string | undefined
  if (!redirectTo) return '/org'
  try {
    return decodeURIComponent(redirectTo)
  } catch {
    return redirectTo
  }
})

const signInUrl = computed(() => {
  const redirectTo = route.query.redirect_to as string | undefined
  if (!redirectTo) return '/'
  return `/?redirect_to=${encodeURIComponent(redirectTo)}`
})
</script>

<style lang="scss" scoped>
.background {
  background: var(--bg-app);
  background-size: cover;
}
</style>
