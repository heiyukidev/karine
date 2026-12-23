import { colors } from '@/lib/design-tokens'
import React, { useState, useCallback } from 'react'
import { Alert, View } from 'react-native'
import { useRouter, useGlobalSearchParams, Stack } from 'expo-router'
import { trim } from 'lodash'

import { Text } from '@/components/ui/text'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { createdId, useOrgDeviceCopy } from '@/hooks/deviceCopy'
import { createManageSaveChrome } from '@karine/task-logic/manage-save-chrome'
import { leaveRoute } from '@/logic/leaveRoute'

export default function NewListScreen() {
  const router = useRouter()
  const copy = useOrgDeviceCopy()
  const { orgId } = useGlobalSearchParams<{ orgId: string }>()
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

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
        mode: 'create',
        orgId: orgId ?? '',
        name,
        write: async ({ name: nextName }) => {
          const id = createdId(copy.write({ type: 'createList', name: nextName }))
          return id === null ? null : { _id: id }
        },
      })
    } finally {
      setSaving(false)
    }
  }, [name, orgId, copy, router])

  return (
    <View className="flex-1 bg-app px-4 py-6">
      <Stack.Screen options={{ title: 'New List' }} />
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
        <Button onPress={handleSubmit} disabled={!trim(name) || saving}>
          <Text>{saving ? 'Saving...' : 'Create List'}</Text>
        </Button>
      </View>
    </View>
  )
}
