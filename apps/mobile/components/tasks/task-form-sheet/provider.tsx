import React, { type ReactNode, useCallback, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'

import {
  TaskFormSheetContext,
  type TaskFormSheetContextValue,
  type TaskFormSheetCreateOptions,
  type TaskFormSheetDefaults,
} from './context'
import { CreatePanel } from './create-panel'
import { styles } from './styles'

export function TaskFormSheetProvider({ children }: { children: ReactNode }) {
  const [sheetDefaults, setSheetDefaults] = useState<TaskFormSheetDefaults>({})
  const createTapStartedAtMsRef = useRef<number | null>(null)
  const [createPanelSession, setCreatePanelSession] = useState<TaskFormSheetCreateOptions | null>(null)

  const dismissCreatePanel = useCallback(() => {
    setCreatePanelSession(null)
    createTapStartedAtMsRef.current = null
  }, [])

  const openCreate = useCallback((options?: TaskFormSheetCreateOptions) => {
    createTapStartedAtMsRef.current = global.performance?.now?.() ?? Date.now()
    setCreatePanelSession(options ?? {})
  }, [])

  const createPanelOpen = createPanelSession !== null

  const value = useMemo<TaskFormSheetContextValue>(
    () => ({
      openCreate,
      dismiss: dismissCreatePanel,
      createPanelOpen,
      hideFab: Boolean(sheetDefaults.hideFab),
      setDefaults: setSheetDefaults,
    }),
    [openCreate, dismissCreatePanel, createPanelOpen, sheetDefaults.hideFab],
  )

  return (
    <TaskFormSheetContext.Provider value={value}>
      <View style={styles.rootFlex}>
        {children}
        <CreatePanel
          hostActive
          visible={createPanelOpen}
          session={createPanelSession}
          sheetDefaults={sheetDefaults}
          createTapStartedAtMsRef={createTapStartedAtMsRef}
          onDismiss={dismissCreatePanel}
        />
      </View>
    </TaskFormSheetContext.Provider>
  )
}
