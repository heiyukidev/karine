import { colors } from '@/lib/design-tokens'
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { Alert, Pressable, Switch, View } from 'react-native'
import { useRouter, useGlobalSearchParams, Stack } from 'expo-router'
import { includes, map, trim } from 'lodash'
import { isCollectionList } from '@karine/task-logic/list-kind'

import { Text } from '@/components/ui/text'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ListShareSheet } from '@/components/lists/list-share-sheet'
import { useArchiveTeam, useTeamById, useUpdateTeam } from '@/hooks/team'
import { useOwnedTeams } from '@/hooks/listSharing'
import { createListArchiveChrome, createManageSaveChrome } from '@karine/task-logic/manage-save-chrome'
import { leaveRoute } from '@/logic/leaveRoute'
import { presentAlert, presentConfirm } from '@/logic/rnPresent'
import { showToast } from '@/components/ui/toast'

export default function EditListScreen() {
  const router = useRouter()
  const { orgId, listId } = useGlobalSearchParams<{ orgId: string; listId: string }>()
  const { team } = useTeamById(listId ?? '')
  const { teams: ownedTeams } = useOwnedTeams(orgId)
  const updateTeam = useUpdateTeam()
  const archiveTeam = useArchiveTeam()
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [shareVisible, setShareVisible] = useState(false)
  const hasSeeded = useRef(false)

  const isOwner = includes(map(ownedTeams, '_id'), listId)
  const isCollection = isCollectionList(team)
  // ownerIds hold Convex user ids, so gate on the owned Lists rather than the Clerk device id.
  const canChangeKind = isOwner && team?.isDeletable !== false
  // Same rule as web Settings → Lists and the server: only an owner archives, and never the Inbox.
  const canArchive = isOwner && team?.isDeletable !== false

  const handleCollectionChange = useCallback(
    (next: boolean) => {
      void updateTeam({ teamId: listId ?? '', kind: next ? 'collection' : 'tasks' })
    },
    [listId, updateTeam],
  )

  useEffect(() => {
    if (team && !hasSeeded.current) {
      hasSeeded.current = true
      setName(team.name)
    }
  }, [team])

  const handleSubmit = useCallback(async () => {
    setSaving(true)
    try {
      await createManageSaveChrome({
        present: {
          alert: Alert.alert,
          navigate: leaveRoute(router),
        },
      }).save({
        entity: 'list',
        mode: 'edit',
        orgId: orgId ?? '',
        name,
        listId: listId ?? '',
        write: ({ name: nextName, listId: nextListId }) => updateTeam({ teamId: nextListId, name: nextName }),
      })
    } finally {
      setSaving(false)
    }
  }, [name, listId, orgId, updateTeam, router])

  const archiveChrome = useMemo(
    () => createListArchiveChrome({ present: { alert: presentAlert, confirm: presentConfirm, toast: showToast } }),
    [],
  )

  const handleArchive = useCallback(async () => {
    const result = await archiveChrome.archiveList({ teamId: listId ?? '', name: team?.name ?? '', write: archiveTeam })
    if (result.kind === 'done') router.back()
  }, [archiveChrome, archiveTeam, listId, router, team?.name])

  if (!team) {
    return (
      <View className="flex-1 bg-app items-center justify-center">
        <Text className="text-secondary">Loading...</Text>
      </View>
    )
  }

  return (
    <View className="flex-1 bg-app px-4 py-6">
      <Stack.Screen options={{ title: 'Edit List' }} />
      <View className="gap-4">
        <View>
          <Text className="text-sm text-secondary mb-1">Name</Text>
          <Input
            value={name}
            onChangeText={setName}
            placeholder="List name"
            placeholderTextColor={colors.textTertiary}
            autoFocus
          />
        </View>
        {team.isDeletable !== false ? (
          <View className="flex-row items-center justify-between min-h-11">
            <View className="flex-1 pr-3">
              <Text className="text-base text-primary">Collection</Text>
              <Text className="text-sm text-secondary">Holds items, not work. Its tasks stay out of Review.</Text>
            </View>
            <Switch
              value={isCollection}
              onValueChange={handleCollectionChange}
              disabled={!canChangeKind}
              accessibilityLabel="Collection"
              trackColor={{ false: colors.textTertiary, true: colors.accent }}
              thumbColor={colors.text}
            />
          </View>
        ) : null}
        <Button onPress={handleSubmit} disabled={!trim(name) || saving}>
          <Text>{saving ? 'Saving...' : 'Save Changes'}</Text>
        </Button>
        {isOwner ? (
          <Pressable
            className="min-h-11 items-center justify-center rounded-lg border border-line mt-2"
            onPress={() => setShareVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Share list"
          >
            <Text className="text-primary text-base font-medium">Share</Text>
          </Pressable>
        ) : null}
        {canArchive ? (
          <Pressable
            className="min-h-11 items-center justify-center rounded-lg border border-line"
            onPress={() => void handleArchive()}
            accessibilityRole="button"
            accessibilityLabel="Archive list"
            testID="list-edit-archive"
          >
            <Text className="text-danger text-base font-medium">Archive</Text>
          </Pressable>
        ) : null}
      </View>
      {listId && team ? (
        <ListShareSheet
          visible={shareVisible}
          teamId={listId}
          listName={team.name}
          onDismiss={() => setShareVisible(false)}
        />
      ) : null}
    </View>
  )
}
