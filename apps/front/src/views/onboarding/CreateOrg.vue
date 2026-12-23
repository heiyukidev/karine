<template>
  <section class="text-center">
    <p class="text-base leading-relaxed">Welcome, I'm Karine!</p>
    <p class="text-base leading-relaxed">To get started, what's the name of your organization?</p>
    <form @submit.prevent="addOrg">
      <TextInput v-model="name" label="Organization Name" placeholder="Organization Name" />
      <ButtonPrimary text="Create Organization" type="submit" />
    </form>
  </section>
</template>

<script lang="ts" setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import TextInput from '@/components/forms/TextInput.vue'
import ButtonPrimary from '@/components/atoms/ButtonPrimary.vue'
import { useCreateOrg } from '@/hooks/orgs.hooks'
import { notify } from '@/lib/toast'

const name = ref('')
const router = useRouter()
const createOrg = useCreateOrg()

const addOrg = async () => {
  if (!name.value.trim()) return
  try {
    const result = await createOrg({ name: name.value })
    const orgId = result?.org?._id
    router.push(`/org/${orgId}/home`)
  } catch (err: unknown) {
    console.error(err)
    notify({
      title: 'Error',
      text: err instanceof Error ? err.message : 'An error has occurred',
      type: 'error',
    })
  }
}
</script>
