import { colors } from '@/lib/design-tokens'
import React, { useState, useCallback } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import { useRouter, useGlobalSearchParams, Stack } from 'expo-router'
import { map, trim } from 'lodash'
import { Check } from 'lucide-react-native'

import { Text } from '@/components/ui/text'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { createdId, useOrgDeviceCopy } from '@/hooks/deviceCopy'
import { useActiveTeams } from '@/hooks/team'
import { cn } from '@/lib/utils'
import { PRESET_COLORS } from '@/lib/tag-colors'
import { createManageSaveChrome } from '@karine/task-logic/manage-save-chrome'
import { leaveRoute } from '@/logic/leaveRoute'

export default function NewTagScreen() {
  const router = useRouter()
  const copy = useOrgDeviceCopy()
  const { orgId } = useGlobalSearchParams<{ orgId: string }>()
  const { teams } = useActiveTeams()
  const [title, setTitle] = useState('')
  const [color, setColor] = useState(PRESET_COLORS[0])
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null)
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
        entity: 'tag',
        mode: 'create',
        orgId: orgId ?? '',
        title,
        teamId: selectedTeamId ?? '',
        write: async ({ title: nextTitle, teamId }) => {
          const id = createdId(copy.write({ type: 'createTag', teamId, title: nextTitle, color }))
          return id === null ? null : { _id: id }
        },
      })
    } finally {
      setSaving(false)
    }
  }, [title, color, orgId, selectedTeamId, copy, router])

  return (
    <ScrollView className="flex-1 bg-app px-4 py-6">
      <Stack.Screen options={{ title: 'New Tag' }} />
      <View className="gap-4">
        <View>
          <Text className="text-sm text-secondary mb-1">Title</Text>
          <Input
            value={title}
            onChangeText={setTitle}
            placeholder="Tag title"
            placeholderTextColor={colors.textTertiary}
            autoFocus
          />
        </View>
        <View>
          <Text className="text-sm text-secondary mb-2">Color</Text>
          <View className="flex-row flex-wrap gap-3">
            {map(PRESET_COLORS, (c) => (
              <Pressable
                key={c}
                className={cn(
                  'w-11 h-11 rounded-full items-center justify-center',
                  color === c && 'border-2 border-white',
                )}
                style={{ backgroundColor: c }}
                onPress={() => setColor(c)}
              >
                {color === c && <Check size={16} color={colors.text} />}
              </Pressable>
            ))}
          </View>
        </View>
        <View>
          <Text className="text-sm text-secondary mb-2">Team</Text>
          {map(teams, (team) => {
            const selected = selectedTeamId === team._id
            return (
              <Pressable
                key={team._id}
                className={cn(
                  'flex-row items-center min-h-11 px-3 py-2 rounded-md mb-1',
                  selected ? 'bg-card' : 'bg-transparent',
                )}
                onPress={() => setSelectedTeamId(team._id)}
              >
                <View
                  className={cn(
                    'w-5 h-5 rounded-full border items-center justify-center mr-3',
                    selected ? 'bg-accent border-accent' : 'border-line',
                  )}
                >
                  {selected && <View className="w-2 h-2 rounded-full bg-app" />}
                </View>
                <Text className="text-primary text-base">{team.name}</Text>
              </Pressable>
            )
          })}
        </View>
        <Button onPress={handleSubmit} disabled={!trim(title) || !selectedTeamId || saving}>
          <Text>{saving ? 'Saving...' : 'Create Tag'}</Text>
        </Button>
      </View>
    </ScrollView>
  )
}
