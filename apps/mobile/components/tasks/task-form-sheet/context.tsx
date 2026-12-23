import { useFocusEffect } from 'expo-router'
import type { RecurrenceScopeDecision } from '@/hooks/useTaskForm'
import type { EditSubmitOutcome } from '@karine/task-logic/persist'
import type { CaptureComposeValues } from '@/logic/capture/task-form-types'
import { isEqual } from 'lodash'
import { createContext, useCallback, useContext, useRef } from 'react'

/** Named portal for Task edit dropdowns (hosted in a full-screen RN Modal). */
export const TASK_FORM_SHEET_PORTAL_HOST = 'task-form-sheet'

export type TaskFormDropdownTouchContextValue = {
  setChipDropdownLayerOpen: (open: boolean) => void
  setTeamDropdownLayerOpen: (open: boolean) => void
  /** Increment from host to remount menus after Android back / forced close */
  sheetMenuResetKey: number
}

export const TaskFormDropdownTouchContext = createContext<TaskFormDropdownTouchContextValue | null>(null)

const noopDropdownTouch: TaskFormDropdownTouchContextValue = {
  setChipDropdownLayerOpen: () => {},
  setTeamDropdownLayerOpen: () => {},
  sheetMenuResetKey: 0,
}

export function useTaskFormSheetDropdownTouch(): TaskFormDropdownTouchContextValue {
  const ctx = useContext(TaskFormDropdownTouchContext)
  return ctx ?? noopDropdownTouch
}

export type TaskFormSheetDefaults = {
  teamId?: string
  hideFab?: boolean
}

export type MobileCreateEntryPoint = 'fab' | 'resume' | 'unknown'

export type TaskFormSheetCreateOptions = {
  defaults?: Partial<CaptureComposeValues>
  onCreateSuccess?: () => void
  entryPoint?: MobileCreateEntryPoint
}

export type ScopeModalApi = {
  visible: boolean
  dismissScopeModal: () => void
  submit: (scope: RecurrenceScopeDecision) => void | Promise<EditSubmitOutcome | undefined>
}

export type TaskFormSheetContextValue = {
  openCreate: (options?: TaskFormSheetCreateOptions) => void
  dismiss: () => void
  createPanelOpen: boolean
  hideFab: boolean
  setDefaults: (defaults: TaskFormSheetDefaults) => void
}

export const TaskFormSheetContext = createContext<TaskFormSheetContextValue | null>(null)

export const useTaskFormSheet = () => {
  const ctx = useContext(TaskFormSheetContext)
  if (!ctx) {
    throw new Error('useTaskFormSheet must be used within TaskFormSheetProvider')
  }
  return ctx
}

export const useSetTaskFormSheetDefaults = (defaults: TaskFormSheetDefaults) => {
  const { setDefaults } = useTaskFormSheet()
  const defaultsRef = useRef(defaults)

  if (!isEqual(defaultsRef.current, defaults)) {
    defaultsRef.current = defaults
  }

  useFocusEffect(
    useCallback(() => {
      setDefaults(defaultsRef.current)
    }, [setDefaults]),
  )
}
