import { colors } from '@/lib/design-tokens'
import { useCaptureForm } from '@/hooks/useCaptureForm'
import type { CaptureComposeValues } from '@/logic/capture/task-form-types'
import { ICON_SIZE } from '@/lib/constants'
import { showToast } from '@/components/ui/toast'
import { attachmentSubmitErrorMessage } from '@/logic/capture/capture-session'
import type { StagedTaskAttachment } from '@/logic/attachPickPresentation'
import { ArrowUp } from 'lucide-react-native'
import React, { useCallback, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, View, type TextInput as TextInputType } from 'react-native'
import { useStore } from '@tanstack/react-form'

import { Input } from '@/components/ui/input'
import { TASK_FORM_CREATE_BUTTON, TASK_FORM_CAPTURE, TASK_FORM_TITLE_INPUT } from './a11y'
import { CaptureAttachExpand } from './capture-attach-expand'
import { selectFormValues, selectIsSubmitting, styles } from './styles'

export function CreateComposerBody({
  taskForm,
  titleInputRef,
  onFocusTitle,
  onContentHeightChange,
  maxScrollHeight,
  visible = true,
  interactive = true,
}: {
  taskForm: ReturnType<typeof useCaptureForm>
  titleInputRef: React.MutableRefObject<TextInputType | null>
  onFocusTitle?: () => void
  onContentHeightChange?: (height: number) => void
  maxScrollHeight?: number
  visible?: boolean
  interactive?: boolean
}) {
  const { form, submit, canSubmit } = taskForm
  const [naturalContentHeight, setNaturalContentHeight] = useState(0)

  const formValues = useStore(form.store, selectFormValues)
  const isSubmitting = useStore(form.store, selectIsSubmitting)
  const title = formValues.title ?? ''
  const stagedAttachments = formValues.stagedAttachments ?? []

  const handleTitleChange = useCallback(
    (text: string) => {
      form.setFieldValue('title', text)
    },
    [form],
  )

  const handleSubmit = useCallback(async () => {
    try {
      await submit()
    } catch (error) {
      console.error(error)
      showToast(attachmentSubmitErrorMessage(error))
    }
  }, [submit])

  const handleContentLayout = useCallback(
    (height: number) => {
      setNaturalContentHeight(height)
      onContentHeightChange?.(height)
    },
    [onContentHeightChange],
  )

  const applyStagedAttachments = useCallback(
    (next: StagedTaskAttachment[]) => {
      form.setFieldValue('stagedAttachments', next)
    },
    [form],
  )

  const currentStagedAttachments = useCallback(() => form.state.values.stagedAttachments ?? [], [form])

  const needsScroll = maxScrollHeight != null && maxScrollHeight > 0 && naturalContentHeight > maxScrollHeight

  return (
    <ScrollView
      keyboardShouldPersistTaps="always"
      scrollEnabled={needsScroll}
      showsVerticalScrollIndicator={needsScroll}
      style={needsScroll && maxScrollHeight ? { maxHeight: maxScrollHeight } : undefined}
      contentContainerStyle={{ flexGrow: 0 }}
    >
      <View
        style={styles.content}
        onLayout={(e) => handleContentLayout(e.nativeEvent.layout.height)}
        collapsable={false}
        accessible={false}
        importantForAccessibility="yes"
        testID={TASK_FORM_CAPTURE}
        accessibilityViewIsModal
        accessibilityLabel="New task form"
      >
        <CaptureAttachExpand
          visible={visible}
          stagedAttachments={stagedAttachments}
          current={currentStagedAttachments}
          applyNext={applyStagedAttachments}
          title={
            <View collapsable={false} style={styles.titleInputWrap}>
              <Input
                ref={titleInputRef}
                testID={TASK_FORM_TITLE_INPUT}
                accessibilityLabel="Task name"
                variant="composeTitle"
                placeholder="Task name"
                placeholderTextColor={colors.textTertiary}
                value={title}
                onChangeText={handleTitleChange}
                onFocus={onFocusTitle}
                editable={interactive}
                multiline
                blurOnSubmit={false}
                autoCapitalize="sentences"
              />
            </View>
          }
          submit={
            canSubmit ? (
              isSubmitting ? (
                <View style={[styles.submitButton, styles.submitButtonDisabled]}>
                  <ActivityIndicator size="small" color={colors.accent} />
                </View>
              ) : (
                <Pressable
                  testID={TASK_FORM_CREATE_BUTTON}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.submitButton, pressed ? styles.chipPressed : undefined]}
                  onPress={handleSubmit}
                  disabled={isSubmitting}
                  accessibilityLabel="Create task"
                >
                  <ArrowUp size={ICON_SIZE} color={colors.text} strokeWidth={2.5} />
                </Pressable>
              )
            ) : (
              <View style={{ width: 44 }} />
            )
          }
        />
      </View>
    </ScrollView>
  )
}

export type { CaptureComposeValues }
