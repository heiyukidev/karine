import { useEffect } from 'react'
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs'
import { mountOrgTabJumper } from '@/logic/orgEntry'

/**
 * The org tabs show no bar: Tasks is home, and its drawer leads to Settings.
 * This stands in for the bar only to hand Org entry the tab navigator it jumps with.
 */
export function OrgChromeTabBar({ navigation }: BottomTabBarProps) {
  useEffect(() => mountOrgTabJumper(navigation), [navigation])
  return null
}
