import { useSegments } from 'expo-router'
import { includes } from 'lodash'
import { Plus } from 'lucide-react-native'
import React from 'react'
import { TouchableOpacity } from 'react-native'

import { colors, taskFabTokens } from '@/lib/design-tokens'

import { useTaskFormSheet } from './context'

export function TaskFormFab() {
  const { openCreate, createPanelOpen, hideFab } = useTaskFormSheet()
  const segments = useSegments()
  const isOnTaskEditRoute = includes(segments, 'task')

  const showFab = !createPanelOpen && !hideFab && !isOnTaskEditRoute

  if (!showFab) return null

  return (
    <TouchableOpacity
      style={{
        position: 'absolute',
        bottom: taskFabTokens.margin,
        right: 24,
        width: taskFabTokens.size,
        height: taskFabTokens.size,
      }}
      className="rounded-full bg-accent items-center justify-center"
      activeOpacity={0.8}
      onPress={() => openCreate({ entryPoint: 'fab' })}
      accessibilityLabel="Add task"
      accessibilityRole="button"
    >
      <Plus size={28} color={colors.text} />
    </TouchableOpacity>
  )
}
