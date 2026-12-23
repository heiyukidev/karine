<template>
  <div class="relative outline-none" :class="props.disabled ? 'opacity-55' : ''">
    <button
      v-if="hasContent"
      type="button"
      :aria-label="copyAriaLabel"
      class="absolute right-2 top-0 z-sticky inline-flex min-h-11 min-w-11 md:min-h-8 md:min-w-8 items-center justify-center rounded-lg text-secondary hover:bg-active hover:text-primary active:bg-active transition-colors"
      @mousedown.prevent
      @click.stop="copyMarkdown"
    >
      <Check v-if="copied" :size="16" class="text-success" />
      <AlertCircle v-else-if="copyError" :size="16" class="text-danger" />
      <Copy v-else :size="16" />
    </button>
    <EditorContent
      :editor="editor"
      class="task-description-editor markdown-prose text-base leading-relaxed text-primary"
      :class="hasContent ? 'pl-2 pr-12 md:pr-10' : 'px-2'"
    />
  </div>
</template>

<script lang="ts" setup>
import { computed, inject, nextTick, onUnmounted, ref, useId, watch } from 'vue'
import { trim } from 'lodash'
import { AlertCircle, Check, Copy } from 'lucide-vue-next'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import { fieldControlIdKey } from '@/components/forms/field-context'
import {
  createTaskDescriptionExtensions,
  descriptionMarkdownEquals,
  descriptionMarkdownFromEditor,
  handleTaskDescriptionLinkClick,
} from '@/logic/taskDescriptionEditor'
import { annotateMarkdownImagesInRoot, handleMarkdownImageClick } from '@/logic/markdownImageViewer'

const props = withDefaults(
  defineProps<{
    modelValue?: string
    name?: string
    disabled?: boolean
    placeholder?: string
  }>(),
  {
    modelValue: '',
    name: 'description',
    disabled: false,
    placeholder: 'Enter description',
  },
)

const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void
  (event: 'blur'): void
  (event: 'input', payload: Event): void
}>()

const copied = ref(false)
const copyError = ref(false)
let copiedTimeout: ReturnType<typeof setTimeout> | null = null
let copyErrorTimeout: ReturnType<typeof setTimeout> | null = null

const injectedControlId = inject(fieldControlIdKey, undefined)
const fallbackId = useId()
const controlId = computed(() => injectedControlId?.value ?? fallbackId)

const hasContent = computed(() => trim(props.modelValue ?? '') !== '')

const copyAriaLabel = computed(() => {
  if (copied.value) return 'Copied markdown'
  if (copyError.value) return 'Copy failed'
  return 'Copy markdown'
})

const editor = useEditor({
  extensions: createTaskDescriptionExtensions(props.placeholder),
  content: props.modelValue ?? '',
  contentType: 'markdown',
  editable: !props.disabled,
  editorProps: {
    attributes: {
      id: controlId.value,
      class: 'caret-accent outline-none min-h-11 md:min-h-8',
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': 'Task description',
      name: props.name,
    },
    handleClick: (_view, _pos, event) => handleTaskDescriptionLinkClick(event as MouseEvent),
    handleDOMEvents: {
      click: (_view, event) => {
        return handleMarkdownImageClick(event, currentMarkdown())
      },
      blur: () => {
        emit('blur')
        return false
      },
    },
  },
  onCreate: ({ editor: instance }) => {
    annotateMarkdownImagesInRoot(instance.view.dom, descriptionMarkdownFromEditor(instance))
  },
  onSelectionUpdate: ({ editor: instance }) => {
    annotateMarkdownImagesInRoot(instance.view.dom, descriptionMarkdownFromEditor(instance))
  },
  onUpdate: ({ editor: instance }) => {
    const markdown = descriptionMarkdownFromEditor(instance)
    emit('update:modelValue', markdown)
    emit('input', new Event('input'))
    void nextTick(() => {
      annotateMarkdownImagesInRoot(instance.view.dom, markdown)
    })
  },
})

const currentMarkdown = () => {
  const instance = editor.value
  if (!instance) return props.modelValue ?? ''
  return descriptionMarkdownFromEditor(instance)
}

const clearCopyFeedback = () => {
  if (copiedTimeout) {
    clearTimeout(copiedTimeout)
    copiedTimeout = null
  }
  if (copyErrorTimeout) {
    clearTimeout(copyErrorTimeout)
    copyErrorTimeout = null
  }
  copied.value = false
  copyError.value = false
}

const copyMarkdown = async () => {
  clearCopyFeedback()
  try {
    await navigator.clipboard.writeText(currentMarkdown())
    copied.value = true
    copiedTimeout = setTimeout(() => {
      copied.value = false
      copiedTimeout = null
    }, 2000)
  } catch {
    copyError.value = true
    copyErrorTimeout = setTimeout(() => {
      copyError.value = false
      copyErrorTimeout = null
    }, 2000)
  }
}

watch(
  () => props.modelValue,
  (value) => {
    const instance = editor.value
    if (!instance) return
    const incoming = value ?? ''
    if (descriptionMarkdownEquals(descriptionMarkdownFromEditor(instance), incoming)) return
    instance.commands.setContent(incoming, { contentType: 'markdown', emitUpdate: false })
    void nextTick(() => {
      annotateMarkdownImagesInRoot(instance.view.dom, descriptionMarkdownFromEditor(instance))
    })
  },
)

watch(
  () => props.disabled,
  (disabled) => {
    editor.value?.setEditable(!disabled)
  },
)

onUnmounted(() => {
  clearCopyFeedback()
})

defineExpose({
  focus: () => {
    editor.value?.commands.focus('end')
  },
})
</script>
