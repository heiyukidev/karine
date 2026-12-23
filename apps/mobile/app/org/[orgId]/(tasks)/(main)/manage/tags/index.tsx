import { colors } from '@/lib/design-tokens'
import React, { useCallback, useMemo } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import { useRouter, useGlobalSearchParams, usePathname, Stack } from 'expo-router'
import { CloudOff, Pencil, Plus, Trash2 } from 'lucide-react-native'

import { Text } from '@/components/ui/text'
import { showToast } from '@/components/ui/toast'
import { useDidNotSaveMark } from '@/hooks/useTaskDidNotSaveMark'
import { useDrawerTags, useDeleteTag } from '@/hooks/tags'
import { ICON_SIZE_SM, ICON_SIZE_XS } from '@/lib/constants'
import { getManageTagsEditRoute, getManageTagsNewRoute, resolveTasksDrawerSelectedList } from '@/logic/routes'
import { presentAlert, presentConfirm } from '@/logic/rnPresent'
import { createTasksDrawerDeleteChrome } from '@karine/task-logic/tasks-drawer-chrome'
import { leaveRoute } from '@/logic/leaveRoute'

function ManageTagRow({
  title,
  color,
  tagId,
  orgId,
  onEdit,
  onDelete,
}: {
  title: string
  color: string
  tagId: string
  orgId: string
  onEdit: () => void
  onDelete: () => void
}) {
  const didNotSave = useDidNotSaveMark(tagId, orgId)
  return (
    <View className="flex-row items-center min-h-11 py-2">
      <View className="w-3 h-3 rounded-full mr-3" style={{ backgroundColor: color }} />
      {didNotSave ? (
        <View accessibilityLabel="Didn't save" testID={`tag-did-not-save-${tagId}`} className="mr-2">
          <CloudOff size={ICON_SIZE_XS} color={colors.warning} />
        </View>
      ) : null}
      <Text className="flex-1 text-primary text-base" numberOfLines={1}>
        {title}
      </Text>
      <Pressable className="min-h-11 min-w-11 items-center justify-center" onPress={onEdit}>
        <Pencil size={ICON_SIZE_SM} color={colors.textSecondary} />
      </Pressable>
      <Pressable className="min-h-11 min-w-11 items-center justify-center" onPress={onDelete}>
        <Trash2 size={ICON_SIZE_SM} color={colors.danger} />
      </Pressable>
    </View>
  )
}

export default function ManageTagsScreen() {
  const router = useRouter()
  const pathname = usePathname()
  const { orgId } = useGlobalSearchParams<{ orgId: string }>()
  const { tags } = useDrawerTags()
  const deleteTag = useDeleteTag()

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
    (tagId: string) => {
      void deleteChrome.deleteTag({
        orgId: orgId ?? '',
        tagId,
        selected: selectedList,
        write: () => deleteTag({ tagId }),
      })
    },
    [deleteChrome, orgId, selectedList, deleteTag],
  )

  return (
    <View className="flex-1 bg-app">
      <Stack.Screen
        options={{
          title: 'Tags',
          headerRight: () => (
            <Pressable
              className="min-h-11 min-w-11 items-center justify-center"
              onPress={() => router.push(getManageTagsNewRoute(orgId ?? ''))}
            >
              <Plus size={ICON_SIZE_SM} color={colors.text} />
            </Pressable>
          ),
        }}
      />
      <FlatList
        data={tags}
        keyExtractor={(item) => item._id}
        contentContainerClassName="px-4 py-6"
        ListEmptyComponent={<Text className="text-tertiary text-base text-center py-8">No tags yet</Text>}
        ItemSeparatorComponent={() => <View className="border-t border-line" />}
        renderItem={({ item }) => (
          <ManageTagRow
            title={item.title}
            color={item.color}
            tagId={item._id}
            orgId={orgId ?? ''}
            onEdit={() => router.push(getManageTagsEditRoute(orgId ?? '', item._id))}
            onDelete={() => confirmDelete(item._id)}
          />
        )}
      />
    </View>
  )
}
