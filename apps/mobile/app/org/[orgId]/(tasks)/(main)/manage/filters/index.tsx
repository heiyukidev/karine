import { colors } from '@/lib/design-tokens'
import React, { useCallback, useMemo } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import { useRouter, useGlobalSearchParams, usePathname, Stack } from 'expo-router'
import { size } from 'lodash'
import { Pencil, Plus, Trash2 } from 'lucide-react-native'

import { Text } from '@/components/ui/text'
import { showToast } from '@/components/ui/toast'
import { useDashboards, useDeleteDashboard } from '@/hooks/dashboards'
import { ICON_SIZE_SM } from '@/lib/constants'
import { getManageFiltersEditRoute, getManageFiltersNewRoute, resolveTasksDrawerSelectedList } from '@/logic/routes'
import { presentAlert, presentConfirm } from '@/logic/rnPresent'
import { createTasksDrawerDeleteChrome } from '@karine/task-logic/tasks-drawer-chrome'
import { leaveRoute } from '@/logic/leaveRoute'

export default function ManageFiltersScreen() {
  const router = useRouter()
  const pathname = usePathname()
  const { orgId } = useGlobalSearchParams<{ orgId: string }>()
  const { dashboards } = useDashboards(orgId ?? '')
  const deleteDashboard = useDeleteDashboard()

  const selectedList = useMemo(() => resolveTasksDrawerSelectedList({ pathname }), [pathname])

  const deleteChrome = useMemo(
    () =>
      createTasksDrawerDeleteChrome({
        present: {
          alert: presentAlert,
          confirm: presentConfirm,
          toast: showToast,
          navigate: leaveRoute(router),
        },
      }),
    [router],
  )

  const confirmDelete = useCallback(
    (dashboardId: string) => {
      void deleteChrome.deleteFilter({
        orgId: orgId ?? '',
        dashboardId,
        selected: selectedList,
        write: () => deleteDashboard({ dashboardId }),
      })
    },
    [deleteChrome, orgId, selectedList, deleteDashboard],
  )

  return (
    <View className="flex-1 bg-app">
      <Stack.Screen
        options={{
          title: 'Filters',
          headerRight: () => (
            <Pressable
              className="min-h-11 min-w-11 items-center justify-center"
              onPress={() => router.push(getManageFiltersNewRoute(orgId ?? ''))}
            >
              <Plus size={ICON_SIZE_SM} color={colors.text} />
            </Pressable>
          ),
        }}
      />
      <FlatList
        data={dashboards}
        keyExtractor={(item) => item._id}
        contentContainerClassName="px-4 py-6"
        ListEmptyComponent={<Text className="text-tertiary text-base text-center py-8">No filters yet</Text>}
        ItemSeparatorComponent={() => <View className="border-t border-line" />}
        renderItem={({ item }) => (
          <View className="flex-row items-center min-h-11 py-2">
            <View className="flex-1">
              <Text className="text-primary text-base" numberOfLines={1}>
                {item.name}
              </Text>
              <Text className="text-sm text-tertiary">
                {size(item.teamIds)} {size(item.teamIds) === 1 ? 'team' : 'teams'}
              </Text>
            </View>
            <Pressable
              className="min-h-11 min-w-11 items-center justify-center"
              onPress={() => router.push(getManageFiltersEditRoute(orgId ?? '', item._id))}
            >
              <Pencil size={ICON_SIZE_SM} color={colors.textSecondary} />
            </Pressable>
            <Pressable
              className="min-h-11 min-w-11 items-center justify-center"
              onPress={() => confirmDelete(item._id)}
            >
              <Trash2 size={ICON_SIZE_SM} color={colors.danger} />
            </Pressable>
          </View>
        )}
      />
    </View>
  )
}
