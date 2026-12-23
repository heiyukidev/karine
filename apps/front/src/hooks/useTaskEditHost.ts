import { computed, onMounted, onUnmounted, ref, toValue, type MaybeRefOrGetter } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { get, head, toArray } from 'lodash'
import { notify } from '@/lib/toast'
import { occurrenceWriteArgs } from '@karine/types/series'
import { presentConfirmWithButtons } from '@/composables/useConfirmDialog'
import {
  useAddTaskAttachments,
  useGenerateUploadUrl,
  useGetImageUrl,
  useListTaskAttachments,
  useRecordTaskImageExport,
  useRegisterTaskAttachmentUpload,
  useRegisterTaskImageUpload,
  useRemoveTaskAttachment,
  useUpdateTask,
} from '@/hooks/task.hooks'
import { usePlaceTaskMembership } from '@/hooks/taskSharing.hooks'
import { createTaskEditWebHost, type TaskEditWebHostCloseContext, type TaskEditWebHostForm } from '@/logic/taskEditHost'
import { canExportPersistedTaskImage } from '@/logic/taskEditWeb'
import { saveTaskImageInBrowser } from '@/logic/taskImageExport'
import { openTaskEditImageViewer, type TaskEditImageRegistry } from '@/logic/taskEditImageViewer'
import type { RecurrenceScopeDecision, TaskEditPersistForm } from '@karine/task-logic/persist'
import type { TaskEditShareRole } from '@karine/task-logic/edit'

export type UseTaskEditHostInput = {
  persist: TaskEditPersistForm
  form: TaskEditWebHostForm
  taskId: MaybeRefOrGetter<string>
  orgId: MaybeRefOrGetter<string | undefined>
  isRecipientDelegate: MaybeRefOrGetter<boolean>
  shareRole: MaybeRefOrGetter<TaskEditShareRole | undefined>
  imageStorageId: MaybeRefOrGetter<string | undefined>
  getFieldLock?: () => { isGoogleTask: boolean; canEditDateTime: boolean }
}

const presentToast = (message: string) => {
  notify({ title: message, type: 'success' })
}

const presentAlert = (title: string, message: string) => {
  notify({ title, text: message, type: 'error' })
}

export function useTaskEditHost(input: UseTaskEditHostInput) {
  const route = useRoute()
  const router = useRouter()
  const viewTick = ref(0)
  const isPlacing = ref(false)
  const orgIdRef = computed(() => toValue(input.orgId))
  const taskIdRef = computed(() => toValue(input.taskId))
  const baseTaskIdRef = computed(() => get(occurrenceWriteArgs(taskIdRef.value ?? ''), 'baseTaskId') || undefined)
  const imageStorageIdRef = computed(() => toValue(input.imageStorageId))
  const generateUploadUrl = useGenerateUploadUrl()
  const registerTaskImageUpload = useRegisterTaskImageUpload()
  const registerTaskAttachmentUpload = useRegisterTaskAttachmentUpload()
  const addTaskAttachments = useAddTaskAttachments(orgIdRef)
  const updateTask = useUpdateTask(orgIdRef)
  const placeTaskMembership = usePlaceTaskMembership()
  const imageUrl = useGetImageUrl(imageStorageIdRef, baseTaskIdRef)
  const { attachments } = useListTaskAttachments(taskIdRef)
  const recordTaskImageExport = useRecordTaskImageExport()
  const removeTaskAttachment = useRemoveTaskAttachment(orgIdRef)

  const closeContext = (): TaskEditWebHostCloseContext => {
    const currentRouteName = typeof route.name === 'string' ? route.name : undefined
    const tagId = get(route.params, 'tagId')
    return {
      currentRouteName,
      isDashboard: currentRouteName === 'dashboard' || currentRouteName === 'dashboard-edit-task',
      isOrgScoped: typeof currentRouteName === 'string' && currentRouteName.startsWith('org-tasks-'),
      orgId: (get(route.params, 'orgId') as string | undefined) ?? '',
      teamId: get(route.params, 'teamId') as string | undefined,
      tagId: typeof tagId === 'string' ? tagId : undefined,
      query: route.query,
    }
  }

  const host = createTaskEditWebHost({
    persist: input.persist,
    form: input.form,
    close: {
      back: () => router.back(),
      push: (target) => {
        void router.push({
          name: target.name,
          params: target.params,
          query: target.query as typeof route.query | undefined,
        })
      },
      historyBackRouteName: () => {
        const back = get(window.history.state, 'back') as string | undefined
        if (!back) return undefined
        const backRouteName = get(router.resolve(back), 'name')
        return typeof backRouteName === 'string' ? backRouteName : undefined
      },
      getContext: closeContext,
    },
    present: {
      toast: presentToast,
      alert: presentAlert,
      confirm: presentConfirmWithButtons,
      notify: (payload) => {
        notify(payload)
      },
    },
    getFieldLock: input.getFieldLock,
    placeMembership: async ({ taskId, teamId }) => placeTaskMembership(taskId, teamId),
    image: {
      generateUploadUrl: async () => {
        const url = await generateUploadUrl({})
        return url as string
      },
      postFile: async ({ url, type, body }) => {
        const uploadResponse = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': type },
          body,
        })
        if (!uploadResponse.ok) throw new Error('Upload failed')
        return uploadResponse.json()
      },
      registerAttachment: async (args) => {
        await registerTaskAttachmentUpload(args)
      },
      addAttachments: async (taskId, storageIds) => {
        await addTaskAttachments(taskId, storageIds)
      },
      registerTaskImage: async (storageId) => {
        await registerTaskImageUpload(storageId)
      },
      setTaskImage: async (taskId, storageId) => {
        await updateTask(taskId, { imageStorageId: storageId })
      },
      createObjectURL: (file) => URL.createObjectURL(file),
      revokeObjectURL: (uri) => {
        URL.revokeObjectURL(uri)
      },
      recordExport: async ({ storageId, taskId }) => {
        await recordTaskImageExport({ storageId, taskId, surface: 'web', action: 'save' })
      },
      download: saveTaskImageInBrowser,
      removeAttachment: async (taskId, attachmentId) => {
        await removeTaskAttachment(taskId, attachmentId)
      },
      clearTaskImage: async (taskId) => {
        await updateTask(taskId, { imageStorageId: null })
      },
      openViewer: ({ registry, storageId, taskId }) => {
        openTaskEditImageViewer({ registry, storageId, taskId })
      },
    },
    getTaskId: () => toValue(input.taskId),
    getBaseTaskId: () => baseTaskIdRef.value,
    getIsRecipientDelegate: () => toValue(input.isRecipientDelegate) === true,
    getImageState: () => ({
      storageId: imageStorageIdRef.value,
      url: imageUrl.value,
      attachments: attachments.value ?? [],
    }),
    getShareRole: () => toValue(input.shareRole),
    onChange: () => {
      viewTick.value += 1
    },
  })

  const view = computed(() => {
    // Reading the tick subscribes this view to the host's onChange.
    void viewTick.value
    return host.view()
  })

  onMounted(() => {
    host.bindLeave()
  })
  onUnmounted(() => {
    host.stop()
  })
  onBeforeRouteLeave((_to, _from, next) => {
    host.handleRouteLeave(next)
  })

  const localPreviewUri = computed(() => get(view.value, 'localPreviewUri') ?? null)
  const isUploadingImage = computed(() => get(view.value, 'isUploadingImage') === true)

  return {
    view,
    isPlacing,
    isRecurrenceDirty: computed(() => get(view.value, 'isRecurrenceDirty') === true),
    needsScopeDecision: computed(() => get(view.value, 'needsScopeDecision') === true),
    isUploadingImage,
    isSavingImage: computed(() => get(view.value, 'isSavingImage') === true),
    displayImageUrl: computed(() => localPreviewUri.value ?? imageUrl.value ?? null),
    canExportImage: computed(() =>
      canExportPersistedTaskImage({
        storageId: imageStorageIdRef.value,
        url: imageUrl.value,
        localPreviewUri: localPreviewUri.value,
        isUploading: isUploadingImage.value,
      }),
    ),
    imageStorageId: imageStorageIdRef,
    baseTaskId: baseTaskIdRef,
    attachments,
    opened: host.opened,
    note: host.note,
    share: host.share,
    save: host.save,
    onFieldBlur: host.onFieldBlur,
    saveImage: host.saveImage,
    removeImage: host.removeImage,
    scope: (decision: RecurrenceScopeDecision | null) => host.scope(decision),
    discardRecurrence: host.discardRecurrence,
    setHasDueDate: host.setHasDueDate,
    applyDue: host.applyDue,
    applyTickCommand: host.applyTickCommand,
    openTaskImage: (registry: TaskEditImageRegistry) => host.openTaskImage(registry),
    close: () => host.close(),
    place: async (teamId: string) => {
      isPlacing.value = true
      try {
        return await host.place(teamId)
      } finally {
        isPlacing.value = false
      }
    },
    selectImageFromInput: async (event: Event) => {
      const file = head(toArray(get(event.target as HTMLInputElement, 'files'))) as File | undefined
      if (!file) {
        await host.selectImage(null)
        return
      }
      await host.selectImage({
        name: get(file, 'name'),
        type: get(file, 'type'),
        size: get(file, 'size'),
        body: file,
      })
      const inputEl = event.target as HTMLInputElement
      inputEl.value = ''
    },
  }
}
