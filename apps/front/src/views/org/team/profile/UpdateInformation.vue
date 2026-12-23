<template>
  <div>
    <h1 class="text-3xl font-serif font-normal tracking-tight text-primary">Update your personal information</h1>
  </div>
  <div class="mt-5">
    <TextInput v-model="userInformation.firstName" label="First name" />
  </div>
  <div class="mt-5">
    <TextInput v-model="userInformation.lastName" label="Last name" />
  </div>
  <button
    type="button"
    class="mt-4 mb-3 w-full min-h-11 bg-accent hover:bg-accent/90 active:bg-accent/80 active:scale-[0.99] text-on-accent px-4 rounded-md transition duration-fast font-medium"
    @click="save"
  >
    Save
  </button>
</template>

<script lang="ts" setup>
import { ref, watch } from 'vue'
import { notify } from '@/lib/toast'

import TextInput from '@/components/forms/TextInput.vue'
import { useMe } from '@/hooks/me.hooks'
import { useUpdateProfile } from '@/hooks/profile.hooks'

const updateProfile = useUpdateProfile()

const profile = useMe()
const userInformation = ref({
  firstName: '',
  lastName: '',
})

watch(
  [profile],
  () => {
    userInformation.value.firstName = profile?.value?.firstName ?? ''
    userInformation.value.lastName = profile?.value?.lastName ?? ''
  },
  { deep: true, immediate: true },
)

const save = async () => {
  try {
    await updateProfile(userInformation.value.firstName, userInformation.value.lastName)

    notify({
      title: 'Success',
      text: 'Profile updated successfully',
      type: 'success',
    })
  } catch (err: unknown) {
    notify({
      title: 'Error',
      text: err instanceof Error ? err.message : 'An error has occurred',
      type: 'error',
    })
  }
}
</script>
