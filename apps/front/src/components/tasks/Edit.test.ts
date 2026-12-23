// @vitest-environment jsdom

import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Edit from './Edit.vue'

const { tag } = vi.hoisted(() => ({
  tag: {
    id: 'tag-karine',
    title: 'karine',
    color: '',
  },
}))

vi.mock('@/hooks/useTaskEditPage', async () => {
  const { computed, defineComponent, ref } = await import('vue')
  const Field = defineComponent({
    name: 'Field',
    props: { name: { type: String, required: true } },
    setup(props, { slots }) {
      return () =>
        slots.default?.({
          field: {
            name: props.name,
            state: { value: '' },
            handleBlur: () => {},
            handleChange: () => {},
          },
        })
    },
  })

  return {
    useTaskEditPage: () => {
      const values = ref({
        title: 'Write the note',
        description: '',
        tagIds: [tag.id],
        priority: 'Neutral',
        teamId: 'team-1',
        dueDate: new Date('2026-10-26T12:00:00Z'),
        dueTime: new Date('2026-10-26T12:00:00Z'),
        recurrenceRrule: null,
      })
      const form = {
        Field,
        useStore: (selector: (state: { values: typeof values.value }) => unknown) =>
          computed(() => selector({ values: values.value })),
        setFieldValue: (name: string, value: unknown) => {
          values.value = { ...values.value, [name]: value }
        },
      }
      const idle = async () => {}
      return {
        form,
        taskById: ref(null),
        isLoadingTaskById: ref(false),
        taskId: ref('task-1'),
        chromePlan: ref({
          fieldLock: { canEditDateTime: true, isGoogleTask: false },
          header: { showDiscard: false, trailing: 'none' },
          groups: [],
        }),
        showShare: ref(false),
        isPlacing: ref(false),
        needsScopeDecision: ref(false),
        isUploadingImage: ref(false),
        displayImageUrl: ref(''),
        canExportImage: ref(false),
        imageStorageId: ref(null),
        baseTaskId: ref(undefined),
        attachments: ref([]),
        save: idle,
        onFieldBlur: idle,
        scope: idle,
        discardRecurrence: () => {},
        applyTickCommand: idle,
        openTaskImage: () => {},
        close: () => {},
        place: idle,
        selectImageFromInput: () => {},
        removeImage: () => {},
        hasDueDate: ref(false),
        myDone: ref(false),
        archive: idle,
        complete: idle,
        remove: idle,
        unarchive: idle,
        pause: idle,
        toggleMyDone: idle,
        isPausePending: ref(false),
        isMyDonePending: ref(false),
      }
    },
  }
})

vi.mock('@/hooks/tag.hooks', async () => {
  const { ref } = await import('vue')
  return { useTags: () => ({ data: ref([tag]) }) }
})

vi.mock('@/hooks/team.hooks', async () => {
  const { ref } = await import('vue')
  return { useTeams: () => ({ teams: ref([]) }) }
})

vi.mock('@/hooks/task.hooks', async () => {
  const { ref } = await import('vue')
  return {
    useChildTasks: () => ({ children: ref([]) }),
    useCreateWebSubtask: () => vi.fn(),
    useUpdateTask: () => vi.fn(),
  }
})

vi.mock('vue-router', () => ({
  useRoute: () => ({
    params: { orgId: 'org-1', taskId: 'task-1' },
    query: {},
    name: 'task',
  }),
  useRouter: () => ({ replace: vi.fn() }),
}))

vi.mock('@/components/forms/DescriptionField.vue', () => ({
  default: { name: 'DescriptionField', template: '<div />' },
}))

vi.mock('@/components/tasks/TaskEditImageUrlSource.vue', () => ({
  default: { name: 'TaskEditImageUrlSource', template: '<div />' },
}))

vi.mock('@/components/tasks/TickDateCard.vue', () => ({
  default: { name: 'TickDateCard', template: '<div />' },
}))

vi.mock('@/components/tasks/TickListCard.vue', () => ({
  default: { name: 'TickListCard', template: '<div />' },
}))

vi.mock('@/components/tasks/TickPriorityFlags.vue', () => ({
  default: { name: 'TickPriorityFlags', template: '<div />' },
}))

vi.mock('@/components/tasks/TickTagCard.vue', () => ({
  default: { name: 'TickTagCard', template: '<div />' },
}))

vi.mock('@/components/tasks/PlaceTaskPicker.vue', () => ({
  default: { name: 'PlaceTaskPicker', template: '<div />' },
}))

vi.mock('@/components/tasks/TaskShareSheet.vue', () => ({
  default: { name: 'TaskShareSheet', template: '<div />' },
}))

vi.mock('@/components/atoms/RekaModal.vue', () => ({
  default: { name: 'RekaModal', template: '<div />' },
}))

const REMOVE_NAME = 'Remove karine'

function installHiddenUtility() {
  const style = document.createElement('style')
  // Tailwind's `hidden` utility is display:none. jsdom does not load that stylesheet.
  style.textContent = '.hidden { display: none }'
  document.head.appendChild(style)
  return () => style.remove()
}

function isExposed(element: Element): boolean {
  const view = element.ownerDocument.defaultView
  if (!view || !element.isConnected) return false
  let current: Element | null = element
  while (current) {
    if (current.getAttribute('aria-hidden') === 'true') return false
    if (current.hasAttribute('hidden')) return false
    const style = view.getComputedStyle(current)
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false
    current = current.parentElement
  }
  return true
}

describe('Edit tag chips', () => {
  let restoreHidden: (() => void) | undefined
  let wrapper: ReturnType<typeof mount> | undefined

  afterEach(() => {
    wrapper?.unmount()
    restoreHidden?.()
  })

  it('exposes a button named Remove karine while the pointer is not hovering', async () => {
    restoreHidden = installHiddenUtility()
    wrapper = mount(Edit, { attachTo: document.body })
    await flushPromises()
    await nextTick()

    const button = wrapper.get(`button[aria-label="${REMOVE_NAME}"]`)
    const element = button.element as HTMLButtonElement

    expect(element.tagName).toBe('BUTTON')
    expect(element.getAttribute('aria-label')).toBe(REMOVE_NAME)
    expect(isExposed(element), `${REMOVE_NAME} is absent from the accessibility tree`).toBe(true)

    element.focus()
    expect(document.activeElement).toBe(element)
  })
})
