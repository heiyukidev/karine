import { colors } from '@/lib/design-tokens'
import React, { useState, useCallback } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import { useRouter, useGlobalSearchParams, Stack } from 'expo-router'
import { includes, map, trim, without, concat } from 'lodash'
import { Check } from 'lucide-react-native'

import { Text } from '@/components/ui/text'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useActiveTeams } from '@/hooks/team'
import { useCreateDashboard } from '@/hooks/dashboards'
import { cn } from '@/lib/utils'
import { createManageSaveChrome } from '@karine/task-logic/manage-save-chrome'
import { leaveRoute } from '@/logic/leaveRoute'

export default function NewFilterScreen() {
  const router = useRouter()
  const { orgId } = useGlobalSearchParams<{ orgId: string }>()
  const { teams } = useActiveTeams()
  const createDashboard = useCreateDashboard()
  const [name, setName] = useState('')
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  const toggleTeam = useCallback((teamId: string) => {
    setSelectedTeamIds((prev) => (includes(prev, teamId) ? without(prev, teamId) : concat(prev, teamId)))
  }, [])

  const handleSubmit = useCallback(async () => {
    setSaving(true)
    try {
      await createManageSaveChrome({
        present: {
          alert: Alert.alert,
          navigate: leaveRoute(router),
        },
      }).save({
        entity: 'filter',
        mode: 'create',
        orgId: orgId ?? '',
        name,
        write: ({ name: nextName, orgId: nextOrgId }) =>
          createDashboard({ name: nextName, orgId: nextOrgId, teamIds: selectedTeamIds }),
      })
    } finally {
      setSaving(false)
    }
  }, [name, orgId, selectedTeamIds, createDashboard, router])

  return (
    <ScrollView className="flex-1 bg-app px-4 py-6">
      <Stack.Screen options={{ title: 'New Filter' }} />
      <View className="gap-4">
        <View>
          <Text className="text-sm text-secondary mb-1">Name</Text>
          <Input
            value={name}
            onChangeText={setName}
            placeholder="Filter name"
            placeholderTextColor={colors.textTertiary}
            autoFocus
          />
        </View>
        <View>
          <Text className="text-sm text-secondary mb-2">Teams</Text>
          {map(teams, (team) => {
            const selected = includes(selectedTeamIds, team._id)
            return (
              <Pressable
                key={team._id}
                className={cn(
                  'flex-row items-center min-h-11 px-3 py-2 rounded-md mb-1',
                  selected ? 'bg-card' : 'bg-transparent',
                )}
                onPress={() => toggleTeam(team._id)}
              >
                <View
                  className={cn(
                    'w-5 h-5 rounded border items-center justify-center mr-3',
                    selected ? 'bg-accent border-accent' : 'border-line',
                  )}
                >
                  {selected && <Check size={14} color={colors.bgApp} />}
                </View>
                <Text className="text-primary text-base">{team.name}</Text>
              </Pressable>
            )
          })}
        </View>
        <Button onPress={handleSubmit} disabled={!trim(name) || saving}>
          <Text>{saving ? 'Saving...' : 'Create Filter'}</Text>
        </Button>
      </View>
    </ScrollView>
  )
}
