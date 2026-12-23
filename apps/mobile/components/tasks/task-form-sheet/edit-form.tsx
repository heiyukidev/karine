import { colors, inputTokens } from '@/lib/design-tokens'
import IconComponent from '@/components/atoms/Icon'
import { useTaskEditPage } from '@/hooks/useTaskEditPage'
import { Priority, TaskStatus } from '@karine/types'
import { useStore } from '@tanstack/react-form'
import { ArrowLeft, Calendar, Share2 } from 'lucide-react-native'
import { compact, find, get, keyBy, map } from 'lodash'
import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text as RNText,
  TextInput,
  TouchableOpacity,
  View,
  type TextInput as TextInputType,
} from 'react-native'

import { Field } from '@/components/forms/Field'
import { useFieldContext } from '@/components/forms/field-context'
import { PriorityInput } from '@/components/forms/PriorityInput'
import { Text } from '@/components/ui/text'
import { TagsInput } from '@/components/forms/TagsInput'
import { PortalHost } from '@rn-primitives/portal'
import { TASK_FORM_DESCRIPTION_INPUT, TASK_FORM_EDIT, TASK_FORM_TITLE_INPUT } from './a11y'
import { ChipsRow } from './chips-row'
import { TASK_FORM_SHEET_PORTAL_HOST, TaskFormDropdownTouchContext } from './context'
import { DueDatePanel, openDueDatePanelFromKeyboardDismiss, type DueDatePanelRequest } from './due-date-panel'
import { selectFormValues, styles } from './styles'
import { TaskEditAttachments } from './task-edit-attachments'
import { TaskEditReminders } from './task-edit-reminders'
import { TaskEditHabitThread } from './task-edit-habit-thread'
import { TeamSelectorInline } from './team-selector'
import { PlaceMembershipSheet } from '@/components/tasks/place-membership-sheet'
import type { TaskEditLeaveBeforeRemoveEvent, TaskEditLeavePresentAlert } from '@karine/task-logic/persist'
import {
  type ShareStateQueryStatus,
  type TaskEditChromeOverflowItem,
  type TaskEditChromeRow,
} from '@karine/task-logic/edit'
import type { ShareState } from '@/hooks/taskSharing'
import { getPriorityTextClass } from '@karine/task-logic/pipeline'
import { composerDueChip } from '@karine/task-logic/composer'
import { getUserTimezone } from '@karine/datetime'
import { occurrenceWriteArgs } from '@karine/types/series'
import { TaskShareSheet } from '@/components/tasks/task-share-sheet'
import type { ConvexTask } from '@/hooks/tasks'

function EditDescriptionInput({
  value,
  onChangeText,
  editable,
  style,
}: {
  value: string
  onChangeText: (v: string) => void
  editable: boolean
  style: object | undefined
}) {
  const fieldContext = useFieldContext()
  const [contentHeight, setContentHeight] = useState<number>(inputTokens.controlHeightMobile)
  const a11yProps = fieldContext?.labelNativeId
    ? { accessibilityLabelledBy: fieldContext.labelNativeId }
    : { accessibilityLabel: 'Description' }
  const needsScroll = contentHeight >= inputTokens.descriptionMaxHeight

  return (
    <TextInput
      testID={TASK_FORM_DESCRIPTION_INPUT}
      style={style}
      editable={editable}
      placeholder="Description"
      placeholderTextColor={colors.textTertiary}
      value={value}
      onChangeText={onChangeText}
      multiline
      scrollEnabled={needsScroll}
      onContentSizeChange={(event) => setContentHeight(event.nativeEvent.contentSize.height)}
      autoCapitalize="sentences"
      {...a11yProps}
    />
  )
}

function TaskEditOverlayHost({
  children,
  dueDatePanelRequest,
  onDueDatePanelDismiss,
}: {
  children: React.ReactNode
  dueDatePanelRequest: DueDatePanelRequest | null
  onDueDatePanelDismiss: () => void
}) {
  const [chipDropdownOpen, setChipDropdownOpen] = useState(false)
  const [teamDropdownOpen, setTeamDropdownOpen] = useState(false)
  const [menuResetKey, setMenuResetKey] = useState(0)
  const menusOpen = chipDropdownOpen || teamDropdownOpen

  const closeMenus = useCallback(() => {
    setChipDropdownOpen(false)
    setTeamDropdownOpen(false)
    setMenuResetKey((key) => key + 1)
  }, [])

  const dropdownTouchValue = useMemo(
    () => ({
      setChipDropdownLayerOpen: setChipDropdownOpen,
      setTeamDropdownLayerOpen: setTeamDropdownOpen,
      sheetMenuResetKey: menuResetKey,
    }),
    [menuResetKey],
  )

  return (
    <TaskFormDropdownTouchContext.Provider value={dropdownTouchValue}>
      <View style={styles.rootFlex} collapsable={false}>
        {children}
        <Modal
          animationType="none"
          hardwareAccelerated
          onRequestClose={closeMenus}
          presentationStyle={Platform.OS === 'ios' ? 'overFullScreen' : undefined}
          statusBarTranslucent
          transparent
          visible={menusOpen}
        >
          <View collapsable={false} pointerEvents="box-none" style={StyleSheet.absoluteFillObject}>
            <PortalHost name={TASK_FORM_SHEET_PORTAL_HOST} />
          </View>
        </Modal>
        <DueDatePanel request={dueDatePanelRequest} onDismissComplete={onDueDatePanelDismiss} />
      </View>
    </TaskFormDropdownTouchContext.Provider>
  )
}

type UnifiedTaskFormEditProps = {
  taskId: string
  loaded: { formRow: ConvexTask | null; seriesHead: ConvexTask | null }
  isLoadingTaskById: boolean
  shareQuery: { shareState: ShareState | null; status: ShareStateQueryStatus }
  currentUserId?: string | null
  unarchiveScope: unknown
  navigateAway: () => void
  presentAlert: TaskEditLeavePresentAlert
  subscribeBeforeRemove: (handler: (event: TaskEditLeaveBeforeRemoveEvent) => void) => () => void
}

export function UnifiedTaskFormEdit({
  taskId,
  loaded,
  isLoadingTaskById,
  shareQuery,
  currentUserId,
  unarchiveScope,
  navigateAway,
  presentAlert,
  subscribeBeforeRemove,
}: UnifiedTaskFormEditProps) {
  const inputRef = useRef<TextInputType | null>(null)
  const [dueDatePanelRequest, setDueDatePanelRequest] = useState<DueDatePanelRequest | null>(null)
  const [shareSheetVisible, setShareSheetVisible] = useState(false)
  const [placeSheetVisible, setPlaceSheetVisible] = useState(false)
  const {
    taskForm,
    shareRole,
    showShare,
    seriesHead,
    renderPlan: chromePlan,
    myDone,
    complete,
    toggleMyDone,
    archive,
    unarchive,
    pause,
    resume,
    delete: deleteTask,
    isMyDonePending,
  } = useTaskEditPage({
    taskId,
    loaded,
    isLoadingTaskById,
    shareQuery,
    currentUserId,
    unarchiveScope,
    navigateAway,
    presentAlert,
    subscribeBeforeRemove,
  })
  const baseTaskId = useMemo(() => get(occurrenceWriteArgs(taskId ?? ''), 'baseTaskId'), [taskId])

  const {
    form,
    submit,
    needsScopeDecision,
    hasDueDate,
    setHasDueDate,
    dismissScopeModal,
    discardRecurrence,
    attemptLeave,
  } = taskForm
  const FormField = form.Field

  const chromeGroups = useMemo(() => keyBy(get(chromePlan, 'groups'), 'id'), [chromePlan])
  const overflowItems = (get(find(get(chromeGroups, ['chips', 'rows']), { kind: 'overflowChip' }), 'items') ??
    []) as TaskEditChromeOverflowItem[]
  const fieldLock = get(chromePlan, 'fieldLock')

  const handleRecurrenceSave = useCallback(() => {
    void submit()
  }, [submit])

  const handleScopeSubmit = useCallback(
    async (scope: 'thisOccurrence' | 'thisAndAllNext') => {
      await submit(scope)
    },
    [submit],
  )

  const handleDiscardRecurrenceEdit = useCallback(() => {
    void discardRecurrence()
  }, [discardRecurrence])

  const formValues = useStore(form.store, selectFormValues)

  const priorityTextClass = getPriorityTextClass(formValues.priority)

  const dueTimeMs = composerDueChip({
    hasDueDate,
    dueDate: get(formValues, 'dueDate') ?? new Date(),
    dueTime: get(formValues, 'dueTime') ?? new Date(),
    recurrenceRrule: get(formValues, 'recurrenceRrule') ?? null,
    clock: { nowMs: Date.now(), timezone: getUserTimezone() },
  }).dueTimeMs

  useEffect(() => {
    if (!taskForm.isLoading && !taskForm.task) {
      void attemptLeave()
    }
  }, [taskForm.isLoading, taskForm.task, attemptLeave])

  const header = (
    <View className="flex-row items-center justify-between px-3 py-2 border-b border-line min-h-[52px]">
      <View className="flex-row items-center min-h-11">
        <Pressable
          onPress={() => void attemptLeave()}
          hitSlop={8}
          className="min-h-11 min-w-11 justify-center"
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <ArrowLeft size={24} color={colors.text} />
        </Pressable>
        {get(chromePlan, ['header', 'showDiscard']) ? (
          <Pressable
            onPress={handleDiscardRecurrenceEdit}
            hitSlop={8}
            className="min-h-11 justify-center px-2"
            accessibilityRole="button"
            accessibilityLabel="Discard changes"
          >
            <Text className="text-base" style={{ color: colors.danger }}>
              Discard
            </Text>
          </Pressable>
        ) : null}
      </View>
      <Text className="text-base font-semibold flex-1 text-center" style={{ color: colors.text }}>
        {get(chromePlan, ['header', 'title'])}
      </Text>
      {get(
        {
          save: (
            <Pressable
              onPress={handleRecurrenceSave}
              hitSlop={8}
              className="min-h-11 justify-center px-2"
              accessibilityRole="button"
              accessibilityLabel="Save"
            >
              <Text className="text-base font-semibold" style={{ color: colors.accentText }}>
                Save
              </Text>
            </Pressable>
          ),
          share: (
            <Pressable
              onPress={() => setShareSheetVisible(true)}
              hitSlop={8}
              className="min-h-11 min-w-11 justify-center items-center"
              accessibilityRole="button"
              accessibilityLabel="Share task"
            >
              <Share2 size={22} color={colors.text} />
            </Pressable>
          ),
          empty: <View className="min-w-11" />,
        },
        get(chromePlan, ['header', 'trailing']),
      )}
    </View>
  )

  const scopeModal = (
    <Modal
      visible={needsScopeDecision}
      transparent
      animationType="fade"
      onRequestClose={() => {
        dismissScopeModal()
      }}
    >
      <View className="flex-1 items-center justify-center bg-scrim/60">
        <View className="w-80 rounded-lg bg-app border border-line p-5">
          <Text className="text-base font-semibold text-primary mb-1">Edit recurring task</Text>
          <Text className="text-sm text-secondary mb-4">Choose how this edit should be applied.</Text>
          <View className="gap-2">
            <TouchableOpacity
              className="min-h-11 rounded-md border border-line bg-selected px-4 py-2 items-center justify-center"
              onPress={() => void handleScopeSubmit('thisOccurrence')}
            >
              <Text className="text-base text-primary">Update this occurrence</Text>
            </TouchableOpacity>
            <TouchableOpacity
              className="min-h-11 rounded-md border border-line bg-card px-4 py-2 items-center justify-center"
              onPress={() => void handleScopeSubmit('thisAndAllNext')}
            >
              <Text className="text-base text-primary">Update this + all next</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  )

  const shell = (body: React.ReactNode) => (
    <View style={[styles.rootFlex, styles.background]}>
      {header}
      <KeyboardAvoidingView
        style={styles.rootFlex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        {body}
      </KeyboardAvoidingView>
      {scopeModal}
    </View>
  )

  if (taskForm.isLoading || !taskForm.task) {
    return shell(
      <TaskEditOverlayHost
        dueDatePanelRequest={dueDatePanelRequest}
        onDueDatePanelDismiss={() => setDueDatePanelRequest(null)}
      >
        <View style={[styles.rootFlex, styles.content]}>
          <View
            collapsable={false}
            accessible
            importantForAccessibility="yes"
            testID={TASK_FORM_EDIT}
            accessibilityLabel="Edit task form"
          >
            <RNText style={{ color: colors.text, fontSize: 16, paddingVertical: 24 }}>
              {taskForm.isLoading ? 'Loading…' : "This task isn't available."}
            </RNText>
          </View>
        </View>
      </TaskEditOverlayHost>,
    )
  }

  const task = taskForm.task
  const isGoogleTask = get(fieldLock, 'isGoogleTask') === true

  const renderChromeRow = (row: TaskEditChromeRow): React.ReactNode => {
    switch (row.kind) {
      case 'googleSyncBanner':
        return (
          <View style={styles.googleSyncBanner} accessible accessibilityLabel={row.copy}>
            <Calendar size={18} color={colors.accent} strokeWidth={2} />
            <RNText style={styles.googleSyncBannerText}>{row.copy}</RNText>
          </View>
        )
      case 'title':
        return (
          <View style={styles.titleRow}>
            {row.showComplete ? (
              <TouchableOpacity
                style={styles.completeButton}
                onPress={complete}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: task.status === TaskStatus.completed }}
                accessibilityLabel={task.status === TaskStatus.completed ? 'Mark incomplete' : 'Mark complete'}
              >
                <IconComponent name="Square" className={priorityTextClass} />
              </TouchableOpacity>
            ) : null}
            <View style={styles.titleInputWrap}>
              <FormField name="title">
                {(field: { state: { value: string }; handleBlur: () => void; handleChange: (v: string) => void }) => (
                  <TextInput
                    ref={inputRef}
                    testID={TASK_FORM_TITLE_INPUT}
                    accessibilityLabel="Task name"
                    style={[
                      styles.titleInput,
                      styles.titleInputMinWidth,
                      isGoogleTask ? styles.fieldLockedGoogle : undefined,
                    ]}
                    editable={!isGoogleTask}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChangeText={field.handleChange}
                    placeholder="Task name"
                    placeholderTextColor={colors.textTertiary}
                    multiline
                    blurOnSubmit={false}
                    autoCapitalize="sentences"
                  />
                )}
              </FormField>
            </View>
          </View>
        )
      case 'attachments':
        return (
          <TaskEditAttachments taskId={taskId} disabled={isGoogleTask} imageStorageId={get(task, 'imageStorageId')} />
        )
      case 'reminders':
        return (
          <TaskEditReminders taskId={taskId} dueTimeMs={dueTimeMs} isComplete={task.status === TaskStatus.completed} />
        )
      case 'habitThread':
        return <TaskEditHabitThread taskId={taskId} />
      case 'tags':
        return (
          <FormField name="tagIds">
            {(field: { state: { value: string[] }; handleChange: (v: string[]) => void }) => (
              <Field label="Tags" variant="section">
                <TagsInput
                  title={formValues.title ?? ''}
                  tagIds={field.state.value ?? []}
                  onApply={({ title: nextTitle }) => {
                    form.setFieldValue('title', nextTitle)
                  }}
                  teamId={formValues.teamId}
                  disabled={isGoogleTask}
                />
              </Field>
            )}
          </FormField>
        )
      case 'priority':
        return (
          <FormField name="priority">
            {(field: { state: { value: Priority }; handleChange: (v: Priority) => void }) => (
              <Field label="Priority" variant="section">
                <PriorityInput value={field.state.value} onChange={field.handleChange} disabled={isGoogleTask} />
              </Field>
            )}
          </FormField>
        )
      case 'description':
        return (
          <FormField name="description">
            {(field: { state: { value: string }; handleChange: (v: string) => void }) => (
              <Field label="Description" variant="section">
                <EditDescriptionInput
                  value={field.state.value}
                  onChangeText={field.handleChange}
                  editable={!isGoogleTask}
                  style={[styles.descriptionInput, isGoogleTask ? styles.fieldLockedGoogle : undefined]}
                />
              </Field>
            )}
          </FormField>
        )
      case 'myDone':
        return (
          <View className="bg-card/60 rounded-lg p-4 border border-line">
            <View className="flex-row items-center justify-between min-h-11">
              <View className="flex-1 pr-3">
                <RNText className="text-primary text-base font-semibold">My Done</RNText>
                <RNText className="text-secondary text-sm mt-1 leading-relaxed">
                  Marks your part done without completing the task for everyone.
                </RNText>
              </View>
              <Switch
                value={myDone}
                onValueChange={(v) => void toggleMyDone(v)}
                disabled={isMyDonePending}
                trackColor={{ false: colors.textTertiary, true: colors.accent }}
                thumbColor={colors.text}
                accessibilityLabel="My Done"
              />
            </View>
          </View>
        )
      case 'placeOnList':
        return (
          <Pressable
            className="min-h-11 items-center justify-center rounded-lg border border-line bg-card active:opacity-80"
            accessibilityRole="button"
            accessibilityLabel="Place on list"
            onPress={() => setPlaceSheetVisible(true)}
          >
            <RNText className="text-base font-semibold text-primary">Place on list</RNText>
          </Pressable>
        )
      case 'teamSelector':
        return (
          <View style={[styles.footerTeam, styles.footerTeamFull]}>
            <FormField name="teamId">
              {(field: { state: { value: string }; handleChange: (v: string) => void }) => (
                <TeamSelectorInline value={field.state.value} onChange={field.handleChange} />
              )}
            </FormField>
          </View>
        )
      default:
        return null
    }
  }

  return shell(
    <TaskEditOverlayHost
      dueDatePanelRequest={dueDatePanelRequest}
      onDueDatePanelDismiss={() => setDueDatePanelRequest(null)}
    >
      <ScrollView
        style={styles.rootFlex}
        keyboardShouldPersistTaps="always"
        nestedScrollEnabled
        contentContainerStyle={styles.content}
      >
        <View
          collapsable={false}
          accessible={false}
          importantForAccessibility="yes"
          testID={TASK_FORM_EDIT}
          accessibilityLabel="Edit task form"
        >
          <View style={styles.formSections}>
            {map(
              compact([get(chromeGroups, 'banner'), get(chromeGroups, 'fields'), get(chromeGroups, 'outcomes')]),
              (group) =>
                map(get(group, 'rows'), (row) => <Fragment key={get(row, 'kind')}>{renderChromeRow(row)}</Fragment>),
            )}
          </View>

          <ChipsRow
            form={form}
            hasDueDate={hasDueDate}
            onOpenDateSheet={() => {
              openDueDatePanelFromKeyboardDismiss(() => {
                setDueDatePanelRequest({
                  form,
                  setHasDueDate,
                  committedHasDueDate: hasDueDate,
                  canEditDateTime: get(fieldLock, 'canEditDateTime'),
                  allowClearRecurrence: get(fieldLock, 'allowClearRecurrence') !== false,
                })
              })
            }}
            overflowItems={overflowItems}
            fieldLock={fieldLock}
            archive={archive}
            unarchive={unarchive}
            pause={pause}
            resume={resume}
            delete={deleteTask}
          />

          <View style={[styles.footer, styles.footerEdit]}>
            {map(get(chromeGroups, ['footer', 'rows']), (row) => (
              <Fragment key={get(row, 'kind')}>{renderChromeRow(row)}</Fragment>
            ))}
          </View>

          {get(chromePlan, ['overlays', 'placeSheet']) && baseTaskId ? (
            <PlaceMembershipSheet
              visible={placeSheetVisible}
              taskId={baseTaskId}
              onDismiss={() => setPlaceSheetVisible(false)}
              onPlaced={() => void attemptLeave()}
            />
          ) : null}
          {showShare && seriesHead ? (
            <TaskShareSheet
              visible={shareSheetVisible}
              task={seriesHead}
              shareState={get(shareQuery, 'shareState')}
              isOwner={get(shareRole, 'isOwner') === true}
              onDismiss={() => setShareSheetVisible(false)}
            />
          ) : null}
        </View>
      </ScrollView>
    </TaskEditOverlayHost>,
  )
}
