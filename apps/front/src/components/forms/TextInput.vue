<template>
  <Field v-if="label" :label="label" :html-for="controlId">
    <div class="relative">
      <span v-if="props.icon" class="absolute inset-y-0 right-0 flex items-center pr-2">
        <ButtonIcon :ariaLabel="props.iconAriaLabel" :icon="props.icon" @click.prevent="emit('icon-click', $event)" />
      </span>
      <component
        :is="multiline ? 'textarea' : 'input'"
        :value="val ?? ''"
        :id="controlId"
        :type="multiline ? undefined : 'text'"
        :disabled="props.disabled"
        :class="[fieldClass, fieldControlClass, multilineClass, props.icon ? 'pr-12' : '', props.class]"
        :name="props.name"
        :placeholder="props.placeholder"
        :required="props.required"
        :rows="multilineRows"
        @keyup.enter="onEnter"
        @blur="onBlur"
        @input="onInput"
        :autofocus="props.autofocus"
        :maxlength="maxlength"
      />
    </div>
  </Field>
  <div v-else>
    <div class="relative">
      <span v-if="props.icon" class="absolute inset-y-0 right-0 flex items-center pr-2">
        <ButtonIcon :ariaLabel="props.iconAriaLabel" :icon="props.icon" @click.prevent="emit('icon-click', $event)" />
      </span>
      <component
        :is="multiline ? 'textarea' : 'input'"
        :value="val ?? ''"
        :id="controlId"
        :type="multiline ? undefined : 'text'"
        :disabled="props.disabled"
        :class="[fieldClass, fieldControlClass, multilineClass, props.icon ? 'pr-12' : '', props.class]"
        :name="props.name"
        :placeholder="props.placeholder"
        :required="props.required"
        :rows="multilineRows"
        @keyup.enter="onEnter"
        @blur="onBlur"
        @input="onInput"
        :autofocus="props.autofocus"
        :maxlength="maxlength"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, inject, useId, type Component } from 'vue'
import ButtonIcon from '@/components/atoms/ButtonIcon.vue'
import Field from './Field.vue'
import { fieldControlIdKey } from './field-context'
import {
  fieldClassByVariant,
  fieldControlClass,
  fieldSingleLineMultilineClass,
  type InputFieldVariant,
} from './input-classes'

const val = defineModel<string>({ default: '' })

const emit = defineEmits<{
  (event: 'update:value', value: string): void
  (event: 'blur', value: string): void
  (event: 'input', payload: Event): void
  (event: 'keyup-enter', value: string): void
  (event: 'icon-click', payload: MouseEvent): void
}>()

const onInput = (event: Event) => {
  const target = event.target as HTMLInputElement | HTMLTextAreaElement | null
  val.value = target?.value ?? ''
  emit('input', event)
}

const props = withDefaults(
  defineProps<{
    id?: string
    label?: string
    icon?: Component
    iconAriaLabel?: string
    class?: string
    placeholder?: string
    value?: string
    required?: boolean
    autofocus?: boolean
    name?: string
    maxlength?: string
    disabled?: boolean
    variant?: InputFieldVariant
    multiline?: boolean
    rows?: number
  }>(),
  {
    label: '',
    icon: undefined,
    iconAriaLabel: 'Input action',
    class: '',
    placeholder: '',
    required: false,
    autofocus: false,
    disabled: false,
    variant: 'default',
    multiline: false,
  },
)

const injectedControlId = inject(fieldControlIdKey, undefined)
const fallbackId = useId()
const controlId = computed(() => props.id ?? injectedControlId?.value ?? fallbackId)

const fieldClass = computed(() => fieldClassByVariant[props.variant])

const multilineRows = computed(() => (props.multiline ? (props.rows ?? 1) : undefined))

const multilineClass = computed(() => (props.multiline ? fieldSingleLineMultilineClass : ''))

const onEnter = (event: KeyboardEvent) => {
  if (event.shiftKey) return
  const target = event.target as HTMLInputElement | HTMLTextAreaElement | null
  emit('keyup-enter', target?.value ?? '')
}

const onBlur = (event: FocusEvent) => {
  const target = event.target as HTMLInputElement | HTMLTextAreaElement | null
  emit('blur', target?.value ?? '')
}
</script>
