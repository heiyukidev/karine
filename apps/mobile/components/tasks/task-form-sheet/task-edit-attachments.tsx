import { colors } from '@/lib/design-tokens'
import { showToast } from '@/components/ui/toast'
import { occurrenceWriteArgs } from '@karine/types/series'
import type { Id } from '@convex/dataModel'
import {
  useAddTaskAttachments,
  useGenerateTaskAttachmentUploadUrl,
  useListTaskAttachments,
  useRegisterTaskAttachmentUpload,
  useRemoveTaskAttachment,
} from '@/hooks/taskAttachments'
import { useGetImageUrl } from '@/hooks/tasks'
import { useAttachPick } from '@/hooks/useAttachPick'
import { openTaskFromImages } from '@karine/task-logic/image-viewer-chrome'
import { ATTACH_SOURCE_CATALOG, view, type AttachPickSource } from '@/logic/attachPickPresentation'
import { Camera, FileText, Image as ImageIcon, Plus, X } from 'lucide-react-native'
import { findIndex, get, map, size, sortBy, toPairs } from 'lodash'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, ActivityIndicator, Image, Pressable, ScrollView, Text as RNText, View } from 'react-native'
import { Field } from '@/components/forms/Field'
import { styles } from './styles'

const ATTACH_SOURCE_ICONS = {
  camera: Camera,
  photos: ImageIcon,
  files: FileText,
} as const

const ATTACH_SOURCE_A11Y_LABELS = {
  camera: 'Take photo',
  photos: 'Choose from photos',
  files: 'Choose file',
} as const

type TaskEditImageRegistryEntry = {
  url: string
  label: string
  order: number
}

type TaskEditImageRegistry = Record<string, TaskEditImageRegistryEntry>

function TaskEditAttachmentRow({
  attachment,
  taskId,
  order,
  onRemove,
  isRemoving,
  onRegisterImage,
  onOpenImage,
}: {
  attachment: NonNullable<ReturnType<typeof useListTaskAttachments>>[number]
  taskId: string
  order: number
  onRemove: (attachmentId: string) => void
  isRemoving: boolean
  onRegisterImage: (storageId: string, entry: TaskEditImageRegistryEntry | null) => void
  onOpenImage: (storageId: string) => void
}) {
  const isImage = attachment.kind === 'image'
  const imageUrl = useGetImageUrl(isImage ? attachment.storageId : undefined, taskId)
  const label = view({ attachments: [] }).label(attachment)

  useEffect(() => {
    if (!isImage || !imageUrl) {
      onRegisterImage(attachment.storageId, null)
      return
    }
    onRegisterImage(attachment.storageId, { url: imageUrl, label, order })
    return () => onRegisterImage(attachment.storageId, null)
  }, [attachment.storageId, imageUrl, isImage, label, onRegisterImage, order])

  return (
    <View style={styles.captureAttachChip}>
      {isImage && imageUrl ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={() => onOpenImage(attachment.storageId)}
          style={styles.imagePreviewWrap}
        >
          <Image source={{ uri: imageUrl }} style={styles.captureAttachChipThumb} />
        </Pressable>
      ) : (
        <View className="w-9 h-9 items-center justify-center rounded-lg bg-card">
          <FileText size={18} color={colors.textSecondary} />
        </View>
      )}
      <RNText style={styles.captureAttachChipLabel} numberOfLines={1}>
        {label}
      </RNText>
      <Pressable
        className="min-h-11 min-w-11 items-center justify-center"
        accessibilityRole="button"
        accessibilityLabel="Remove attachment"
        disabled={isRemoving}
        onPress={() => onRemove(attachment._id)}
      >
        <X size={16} color={colors.textSecondary} />
      </Pressable>
    </View>
  )
}

function TaskEditOrphanImageRow({
  storageId,
  taskId,
  order,
  onRegisterImage,
  onOpenImage,
}: {
  storageId: string
  taskId: string
  order: number
  onRegisterImage: (storageId: string, entry: TaskEditImageRegistryEntry | null) => void
  onOpenImage: (storageId: string) => void
}) {
  const imageUrl = useGetImageUrl(storageId, taskId)

  useEffect(() => {
    if (!imageUrl) {
      onRegisterImage(storageId, null)
      return
    }
    onRegisterImage(storageId, { url: imageUrl, label: 'Image', order })
    return () => onRegisterImage(storageId, null)
  }, [imageUrl, onRegisterImage, order, storageId])

  if (!imageUrl) {
    return (
      <View style={styles.captureAttachChip}>
        <View className="w-9 h-9 items-center justify-center rounded-lg bg-card">
          <ActivityIndicator color={colors.accent} size="small" />
        </View>
        <RNText style={styles.captureAttachChipLabel} numberOfLines={1}>
          Image
        </RNText>
      </View>
    )
  }

  return (
    <View style={styles.captureAttachChip}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Image"
        onPress={() => onOpenImage(storageId)}
        style={styles.imagePreviewWrap}
      >
        <Image source={{ uri: imageUrl }} style={styles.captureAttachChipThumb} />
      </Pressable>
      <RNText style={styles.captureAttachChipLabel} numberOfLines={1}>
        Image
      </RNText>
    </View>
  )
}

export function TaskEditAttachments({
  taskId,
  disabled = false,
  imageStorageId,
}: {
  taskId: string
  disabled?: boolean
  imageStorageId?: string
}) {
  const seriesRootId = get(occurrenceWriteArgs(taskId), 'baseTaskId') || taskId
  const attachments = useListTaskAttachments(taskId) ?? []
  const census = view({ attachments, legacyImageStorageId: imageStorageId })
  const orphanImageStorageId = census.orphanImageStorageId
  const addTaskAttachments = useAddTaskAttachments()
  const removeTaskAttachment = useRemoveTaskAttachment()
  const generateUploadUrl = useGenerateTaskAttachmentUploadUrl()
  const registerTaskAttachmentUpload = useRegisterTaskAttachmentUpload()

  const [attachExpanded, setAttachExpanded] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const imageRegistryRef = useRef<TaskEditImageRegistry>({})
  const [, bumpRegistryVersion] = useState(0)
  const { pick: pickAttachment, isUploading } = useAttachPick({ disabled })

  const currentCount = census.currentCount
  const canAddMore = census.canAddMore

  const registerImage = useCallback((storageId: string, entry: TaskEditImageRegistryEntry | null) => {
    const previous = imageRegistryRef.current[storageId]
    if (entry) {
      if (previous && previous.url === entry.url && previous.label === entry.label && previous.order === entry.order) {
        return
      }
      imageRegistryRef.current[storageId] = entry
    } else {
      if (!previous) return
      delete imageRegistryRef.current[storageId]
    }
    bumpRegistryVersion((version) => version + 1)
  }, [])

  const handleOpenImage = useCallback(
    (storageId: string) => {
      const images = map(
        sortBy(
          map(toPairs(imageRegistryRef.current), ([id, value]) => ({ id, ...value })),
          'order',
        ),
        (entry) => ({
          id: entry.id,
          url: entry.url,
          alt: entry.label,
          canExport: true,
        }),
      )
      if (findIndex(images, (image) => image.id === storageId) < 0) {
        return
      }
      openTaskFromImages({
        taskId: seriesRootId,
        images,
        storageId,
      })
    },
    [seriesRootId],
  )

  const attachmentOrderOffset = orphanImageStorageId ? 1 : 0

  const persistCandidate = useCallback(
    async (storageId: string) => {
      await addTaskAttachments({ taskId: seriesRootId, storageIds: [storageId as Id<'_storage'>] })
      AccessibilityInfo.announceForAccessibility('Attachment uploaded')
    },
    [addTaskAttachments, seriesRootId],
  )

  const handleRemove = useCallback(
    async (attachmentId: string) => {
      setRemovingId(attachmentId)
      try {
        await removeTaskAttachment({ taskId: seriesRootId, attachmentId: attachmentId as any })
      } catch (error) {
        console.error(error)
        showToast('Could not remove attachment. Please try again.')
      } finally {
        setRemovingId(null)
      }
    },
    [seriesRootId, removeTaskAttachment],
  )

  const handleAttachPick = useCallback(
    async (source: AttachPickSource) => {
      await pickAttachment(source, {
        commit: 'persist',
        currentCount,
        generateUrl: generateUploadUrl,
        register: (args) =>
          registerTaskAttachmentUpload({
            storageId: args.storageId as Id<'_storage'>,
            contentType: args.contentType,
            fileName: args.fileName,
            sizeBytes: args.sizeBytes,
          }),
        afterUpload: persistCandidate,
      })
    },
    [currentCount, generateUploadUrl, pickAttachment, persistCandidate, registerTaskAttachmentUpload],
  )

  const hasAttachments = size(attachments) > 0 || Boolean(orphanImageStorageId)

  return (
    <Field label="Attachments" variant="section">
      <View style={styles.attachSection}>
        {hasAttachments ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={[styles.captureAttachStrip, { marginBottom: 0 }]}
            contentContainerStyle={{ gap: 8 }}
          >
            {orphanImageStorageId ? (
              <TaskEditOrphanImageRow
                storageId={orphanImageStorageId}
                taskId={seriesRootId}
                order={0}
                onRegisterImage={registerImage}
                onOpenImage={handleOpenImage}
              />
            ) : null}
            {map(attachments, (attachment, index) => (
              <TaskEditAttachmentRow
                key={attachment._id}
                attachment={attachment}
                taskId={seriesRootId}
                order={attachmentOrderOffset + index}
                onRemove={handleRemove}
                isRemoving={removingId === attachment._id}
                onRegisterImage={registerImage}
                onOpenImage={handleOpenImage}
              />
            ))}
          </ScrollView>
        ) : null}

        {!disabled && canAddMore ? (
          <>
            <Pressable
              style={({ pressed }) => [styles.attachAddRow, pressed ? styles.chipPressed : undefined]}
              accessibilityRole="button"
              accessibilityLabel="Add attachment"
              accessibilityState={{ expanded: attachExpanded }}
              onPress={() => setAttachExpanded((expanded) => !expanded)}
            >
              <View style={styles.attachAddIcon}>
                <Plus size={20} color={attachExpanded ? colors.accent : colors.textSecondary} strokeWidth={2} />
              </View>
              <RNText style={styles.attachAddLabel}>Add attachment</RNText>
            </Pressable>
            {attachExpanded ? (
              <View style={styles.captureAttachExpandRow}>
                {map(ATTACH_SOURCE_CATALOG, (item) => {
                  const source = get(item, 'source')
                  const Icon = get(ATTACH_SOURCE_ICONS, source)
                  return (
                    <Pressable
                      key={source}
                      style={styles.captureAttachExpandAction}
                      accessibilityRole="button"
                      accessibilityLabel={get(ATTACH_SOURCE_A11Y_LABELS, source)}
                      onPress={() => {
                        void handleAttachPick(source)
                      }}
                    >
                      <Icon size={22} color={colors.textSecondary} />
                      <RNText style={styles.captureAttachExpandLabel}>{get(item, 'label')}</RNText>
                    </Pressable>
                  )
                })}
              </View>
            ) : null}
          </>
        ) : null}

        {isUploading ? (
          <View className="flex-row items-center gap-2">
            <ActivityIndicator color={colors.accent} size="small" />
            <RNText
              className="text-sm text-secondary"
              accessibilityLiveRegion="polite"
              accessibilityLabel="Uploading attachment…"
            >
              Uploading attachment…
            </RNText>
          </View>
        ) : null}
      </View>
    </Field>
  )
}
