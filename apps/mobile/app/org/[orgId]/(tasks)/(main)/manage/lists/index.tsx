import { colors } from '@/lib/design-tokens'
import React, { useCallback, useMemo } from 'react'
import { FlatList, Pressable, View } from 'react-native'
import { useRouter, useGlobalSearchParams, usePathname, Stack } from 'expo-router'
import { filter, find, get, includes, map, size } from 'lodash'
import { CloudOff, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react-native'

import { Text } from '@/components/ui/text'
import { showToast } from '@/components/ui/toast'
import { useDidNotSaveMark } from '@/hooks/useTaskDidNotSaveMark'
import { useArchivedTeams, useDrawerTeams, useDeleteTeam, useUnarchiveTeam } from '@/hooks/team'
import { useOwnedTeams } from '@/hooks/listSharing'
import { ICON_SIZE_SM, ICON_SIZE_XS } from '@/lib/constants'
import { getManageListsEditRoute, getManageListsNewRoute, resolveTasksDrawerSelectedList } from '@/logic/routes'
import { presentAlert, presentConfirm } from '@/logic/rnPresent'
import { createTasksDrawerDeleteChrome } from '@karine/task-logic/tasks-drawer-chrome'
import { createListArchiveChrome } from '@karine/task-logic/manage-save-chrome'
import { leaveRoute } from '@/logic/leaveRoute'

function ManageListRow({
  name,
  listId,
  orgId,
  onEdit,
  onDelete,
}: {
  name: string
  listId: string
  orgId: string
  onEdit: () => void
  onDelete: () => void
}) {
  const didNotSave = useDidNotSaveMark(listId, orgId)
  return (
    <View className="flex-row items-center min-h-11 py-2">
      {didNotSave ? (
        <View accessibilityLabel="Didn't save" testID={`list-did-not-save-${listId}`} className="mr-2">
          <CloudOff size={ICON_SIZE_XS} color={colors.warning} />
        </View>
      ) : null}
      <Text className="flex-1 text-primary text-base" numberOfLines={1}>
        {name}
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

function ArchivedListRow({
  name,
  listId,
  orgId,
  onRestore,
}: {
  name: string
  listId: string
  orgId: string
  onRestore?: () => void
}) {
  const didNotSave = useDidNotSaveMark(listId, orgId)
  return (
    <View className="flex-row items-center min-h-11 py-2">
      {didNotSave ? (
        <View accessibilityLabel="Didn't save" testID={`list-did-not-save-${listId}`} className="mr-2">
          <CloudOff size={ICON_SIZE_XS} color={colors.warning} />
        </View>
      ) : null}
      <Text className="flex-1 text-tertiary text-base" numberOfLines={1}>
        {name}
      </Text>
      {onRestore ? (
        <Pressable
          className="min-h-11 flex-row items-center gap-1.5 px-2"
          onPress={onRestore}
          accessibilityRole="button"
          accessibilityLabel={`Restore ${name}`}
        >
          <RotateCcw size={ICON_SIZE_SM} color={colors.text} />
          <Text className="text-primary text-base font-medium">Restore</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

function ArchivedLists({ orgId }: { orgId: string }) {
  const { teams: archivedTeams } = useArchivedTeams()
  const { teams: ownedTeams } = useOwnedTeams(orgId)
  const unarchiveTeam = useUnarchiveTeam()
  const ownedIds = map(ownedTeams, '_id')

  const archiveChrome = useMemo(
    () => createListArchiveChrome({ present: { alert: presentAlert, confirm: presentConfirm, toast: showToast } }),
    [],
  )

  if (size(archivedTeams) === 0) return null
  return (
    <View className="mt-8" testID="manage-lists-archived">
      <Text className="text-sm text-secondary mb-1">Archived</Text>
      {map(archivedTeams, (team, index) => (
        <View key={team._id} className={index > 0 ? 'border-t border-line' : undefined}>
          <ArchivedListRow
            name={team.name}
            listId={team._id}
            orgId={orgId}
            // Only an owner restores, as the server rules; a shared List's other members just see it here.
            onRestore={
              includes(ownedIds, team._id)
                ? () => void archiveChrome.restoreList({ teamId: team._id, write: unarchiveTeam })
                : undefined
            }
          />
        </View>
      ))}
    </View>
  )
}

export default function ManageListsScreen() {
  const router = useRouter()
  const pathname = usePathname()
  const { orgId } = useGlobalSearchParams<{ orgId: string }>()
  const { teams } = useDrawerTeams()
  const deleteTeam = useDeleteTeam()

  const userTeams = filter(teams, (t) => t.isDeletable !== false)
  const inboxTeamId =
    get(
      find(teams, (t) => t.isDeletable === false),
      '_id',
    ) ?? null

  const selectedList = useMemo(() => resolveTasksDrawerSelectedList({ pathname, inboxTeamId }), [pathname, inboxTeamId])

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
    (teamId: string) => {
      void deleteChrome.deleteList({
        orgId: orgId ?? '',
        teamId,
        selected: selectedList,
        inboxTeamId,
        write: () => deleteTeam({ teamId }),
      })
    },
    [deleteChrome, orgId, selectedList, inboxTeamId, deleteTeam],
  )

  return (
    <View className="flex-1 bg-app">
      <Stack.Screen
        options={{
          title: 'Lists',
          headerRight: () => (
            <Pressable
              className="min-h-11 min-w-11 items-center justify-center"
              onPress={() => router.push(getManageListsNewRoute(orgId ?? ''))}
            >
              <Plus size={ICON_SIZE_SM} color={colors.text} />
            </Pressable>
          ),
        }}
      />
      <FlatList
        data={userTeams}
        keyExtractor={(item) => item._id}
        contentContainerClassName="px-4 py-6"
        ListEmptyComponent={<Text className="text-tertiary text-base text-center py-8">No active lists</Text>}
        ItemSeparatorComponent={() => <View className="border-t border-line" />}
        ListFooterComponent={<ArchivedLists orgId={orgId ?? ''} />}
        renderItem={({ item }) => (
          <ManageListRow
            name={item.name}
            listId={item._id}
            orgId={orgId ?? ''}
            onEdit={() => router.push(getManageListsEditRoute(orgId ?? '', item._id))}
            onDelete={() => confirmDelete(item._id)}
          />
        )}
      />
    </View>
  )
}
