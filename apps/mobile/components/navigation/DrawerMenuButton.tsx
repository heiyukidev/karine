import { colors } from '@/lib/design-tokens'
import React from 'react'
import { Pressable } from 'react-native'
import { Menu } from 'lucide-react-native'
import { DrawerActions } from '@react-navigation/native'
import { useNavigation } from 'expo-router'
import { TASKS_DRAWER_MENU_BUTTON_A11Y } from '@/logic/tasksDrawerNav'

export function DrawerMenuButton() {
  const navigation = useNavigation()

  const openDrawer = () => {
    navigation.dispatch(DrawerActions.openDrawer())
  }

  return (
    <Pressable onPress={openDrawer} hitSlop={8} className="ml-2" {...TASKS_DRAWER_MENU_BUTTON_A11Y}>
      <Menu size={22} color={colors.text} />
    </Pressable>
  )
}
