import { colors } from '@/lib/design-tokens'
import { ICON_SIZE, ICON_SIZE_SM } from '@/lib/constants'
import { useAttachPick } from '@/hooks/useAttachPick'
import { ATTACH_SOURCE_CATALOG, type AttachPickSource, type StagedTaskAttachment } from '@/logic/attachPickPresentation'
import {
  applyCaptureAttachExpand,
  captureAttachStripView,
  removeCaptureAttachChip,
  type CaptureAttachChip,
  type CaptureAttachExpandCause,
} from '@/logic/capture/attach-expand'
import { openStagedLocal } from '@karine/task-logic/image-viewer-chrome'
import { get, map, size } from 'lodash'
import { Camera, FileText, Image as ImageIcon, Plus, X } from 'lucide-react-native'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Image, Pressable, ScrollView, Text as RNText, View } from 'react-native'

import {
  TASK_FORM_CAPTURE_ATTACH_BUTTON,
  TASK_FORM_CAPTURE_ATTACH_CAMERA,
  TASK_FORM_CAPTURE_ATTACH_EXPAND,
  TASK_FORM_CAPTURE_ATTACH_FILES,
  TASK_FORM_CAPTURE_ATTACH_PHOTOS,
  TASK_FORM_CAPTURE_ATTACH_STRIP,
} from './a11y'
import { styles } from './styles'

const PICK_ICONS = {
  camera: Camera,
  photos: ImageIcon,
  files: FileText,
} as const

const PICK_TEST_IDS = {
  camera: TASK_FORM_CAPTURE_ATTACH_CAMERA,
  photos: TASK_FORM_CAPTURE_ATTACH_PHOTOS,
  files: TASK_FORM_CAPTURE_ATTACH_FILES,
} as const

function useCaptureAttachExpand({
  visible,
  stagedAttachments,
  current,
  applyNext,
}: {
  visible: boolean
  stagedAttachments: StagedTaskAttachment[]
  current: () => StagedTaskAttachment[]
  applyNext: (next: StagedTaskAttachment[]) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const { pick: pickAttachment, isLaunching, reset } = useAttachPick()
  const wasVisibleRef = useRef(false)
  const strip = captureAttachStripView(stagedAttachments)

  const applyExpand = useCallback((cause: CaptureAttachExpandCause) => {
    setExpanded((currentExpanded) => applyCaptureAttachExpand(currentExpanded, cause))
  }, [])

  useEffect(() => {
    if (!visible) {
      applyExpand('collapse')
      reset()
      wasVisibleRef.current = false
      return
    }
    if (!wasVisibleRef.current) {
      applyExpand('collapse')
      reset()
    }
    wasVisibleRef.current = true
  }, [applyExpand, reset, visible])

  const pick = useCallback(
    async (source: AttachPickSource) => {
      await pickAttachment(source, {
        commit: 'stage',
        current: current(),
        applyNext,
      })
      applyExpand('pick')
    },
    [applyExpand, applyNext, current, pickAttachment],
  )

  const toggle = useCallback(() => {
    applyExpand('toggle')
  }, [applyExpand])

  const remove = useCallback(
    (attachmentId: string) => {
      applyNext(removeCaptureAttachChip(current(), attachmentId))
    },
    [applyNext, current],
  )

  return {
    expanded,
    pick,
    chips: strip.chips,
    showStrip: strip.showStrip,
    picking: isLaunching,
    toggle,
    remove,
  }
}

function CaptureAttachStrip({
  chips,
  stagedAttachments,
  onRemove,
}: {
  chips: CaptureAttachChip[]
  stagedAttachments: StagedTaskAttachment[]
  onRemove: (attachmentId: string) => void
}) {
  if (size(chips) === 0) return null

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.captureAttachStrip}
      testID={TASK_FORM_CAPTURE_ATTACH_STRIP}
      accessibilityLabel="Staged attachments"
    >
      {map(chips, (chip) => (
        <View key={chip.id} style={styles.captureAttachChip}>
          {chip.isImage ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${chip.label}`}
              onPress={() => openStagedLocal({ attachments: stagedAttachments, attachmentId: chip.id })}
            >
              <Image source={{ uri: chip.uri }} style={styles.captureAttachChipThumb} />
            </Pressable>
          ) : (
            <View
              style={[
                styles.captureAttachChipThumb,
                { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSelected },
              ]}
            >
              <FileText size={ICON_SIZE_SM} color={colors.textSecondary} strokeWidth={2} />
            </View>
          )}
          <RNText style={styles.captureAttachChipLabel} numberOfLines={1}>
            {chip.label}
          </RNText>
          <Pressable onPress={() => onRemove(chip.id)} accessibilityLabel={`Remove ${chip.label}`} hitSlop={8}>
            <X size={ICON_SIZE_SM} color={colors.textSecondary} strokeWidth={2} />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  )
}

function CaptureAttachExpandRow({
  expanded,
  picking,
  onPick,
}: {
  expanded: boolean
  picking: boolean
  onPick: (source: AttachPickSource) => void
}) {
  if (!expanded) return null

  return (
    <View
      style={styles.captureAttachExpandRow}
      testID={TASK_FORM_CAPTURE_ATTACH_EXPAND}
      accessibilityLabel="Attachment options"
    >
      {map(ATTACH_SOURCE_CATALOG, (action) => {
        const Icon = get(PICK_ICONS, get(action, 'source'))
        return (
          <Pressable
            key={get(action, 'source')}
            style={styles.captureAttachExpandAction}
            onPress={() => onPick(get(action, 'source'))}
            disabled={picking}
            testID={get(PICK_TEST_IDS, get(action, 'source'))}
            accessibilityLabel={get(action, 'label')}
          >
            <Icon size={ICON_SIZE} color={colors.accent} strokeWidth={2} />
            <RNText style={styles.captureAttachExpandLabel}>{get(action, 'label')}</RNText>
          </Pressable>
        )
      })}
    </View>
  )
}

function CaptureAttachPlus({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  return (
    <Pressable
      testID={TASK_FORM_CAPTURE_ATTACH_BUTTON}
      style={[styles.captureAttachToggle, expanded ? styles.captureAttachToggleActive : undefined]}
      onPress={onToggle}
      accessibilityLabel={expanded ? 'Hide attachments' : 'Add attachment'}
      accessibilityState={{ expanded }}
    >
      <Plus size={ICON_SIZE} color={colors.accent} strokeWidth={2} />
    </Pressable>
  )
}

export function CaptureAttachExpand({
  visible,
  stagedAttachments,
  current,
  applyNext,
  title,
  submit,
}: {
  visible: boolean
  stagedAttachments: StagedTaskAttachment[]
  current: () => StagedTaskAttachment[]
  applyNext: (next: StagedTaskAttachment[]) => void
  title: React.ReactNode
  submit: React.ReactNode
}) {
  const attachExpand = useCaptureAttachExpand({
    visible,
    stagedAttachments,
    current,
    applyNext,
  })

  return (
    <>
      <CaptureAttachStrip
        chips={attachExpand.chips}
        stagedAttachments={stagedAttachments}
        onRemove={attachExpand.remove}
      />
      {title}
      <CaptureAttachExpandRow
        expanded={attachExpand.expanded}
        picking={attachExpand.picking}
        onPick={(source) => {
          void attachExpand.pick(source)
        }}
      />
      <View style={styles.captureFooterRow}>
        <CaptureAttachPlus expanded={attachExpand.expanded} onToggle={attachExpand.toggle} />
        <View style={{ flex: 1 }} />
        {submit}
      </View>
    </>
  )
}
