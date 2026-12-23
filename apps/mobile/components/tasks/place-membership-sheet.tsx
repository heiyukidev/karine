import { colors } from '@/lib/design-tokens'
import React, { useCallback, useMemo, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, View } from 'react-native'
import { find, map } from 'lodash'
import { ChevronRight } from 'lucide-react-native'

import { SlideUpPanel } from '@/components/ui/slide-up-panel'
import { Text } from '@/components/ui/text'
import { showToast } from '@/components/ui/toast'
import { usePlaceMembership } from '@/hooks/taskSharing'
import { useActiveTeams } from '@/hooks/team'
import { createPlaceChrome, resolvePlaceChromeView } from '@karine/task-logic/place-chrome'

type Props = {
  visible: boolean
  taskId: string
  onDismiss: () => void
  onPlaced?: () => void
}

export function PlaceMembershipSheet({ visible, taskId, onDismiss, onPlaced }: Props) {
  const { teams } = useActiveTeams()
  const placeMembership = usePlaceMembership()
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null)
  const [isPlacing, setIsPlacing] = useState(false)

  const handleDismiss = useCallback(() => {
    setSelectedOrgId(null)
    onDismiss()
  }, [onDismiss])

  const chrome = useMemo(
    () =>
      createPlaceChrome({
        taskId,
        ports: { placeMembership },
        present: {
          alert: (title, message) => {
            Alert.alert(title, message)
          },
          toast: showToast,
          dismiss: () => {
            onPlaced?.()
            handleDismiss()
          },
        },
      }),
    [handleDismiss, onPlaced, placeMembership, taskId],
  )
  const orgGroups = useMemo(() => resolvePlaceChromeView({ teams }).orgGroups, [teams])
  const selectedOrgTeams = useMemo(
    () => find(orgGroups, (g) => g.orgId === selectedOrgId)?.teams ?? [],
    [orgGroups, selectedOrgId],
  )

  const handlePlace = useCallback(
    async (teamId: string) => {
      setIsPlacing(true)
      try {
        await chrome.place(teamId)
      } finally {
        setIsPlacing(false)
      }
    },
    [chrome],
  )

  return (
    <SlideUpPanel visible={visible} onDismiss={handleDismiss} heightFraction={0.6}>
      <View className="flex-1 px-5 pt-2 pb-4">
        <Text className="text-primary text-lg font-semibold mb-1">Place on list</Text>
        <Text className="text-secondary text-sm mb-4 leading-relaxed">
          Choose an organization and list. The task will leave Shared Inbox.
        </Text>

        {isPlacing ? (
          <ActivityIndicator color={colors.accent} className="my-8" />
        ) : selectedOrgId === null ? (
          <View>
            <Text className="text-xs font-medium text-tertiary mb-2">Organization</Text>
            {map(orgGroups, (group) => (
              <Pressable
                key={group.orgId}
                className="flex-row items-center justify-between min-h-11 py-3 border-b border-line"
                onPress={() => setSelectedOrgId(group.orgId)}
                accessibilityRole="button"
                accessibilityLabel={`Select organization ${group.orgId}`}
              >
                <Text className="text-primary text-base flex-1" numberOfLines={1}>
                  {group.orgId}
                </Text>
                <ChevronRight size={20} color={colors.textSecondary} />
              </Pressable>
            ))}
          </View>
        ) : (
          <View>
            <Pressable
              className="mb-3 min-h-9 justify-center"
              onPress={() => setSelectedOrgId(null)}
              accessibilityRole="button"
              accessibilityLabel="Back to organizations"
            >
              <Text className="text-sm" style={{ color: colors.accent }}>
                ← Organizations
              </Text>
            </Pressable>
            <Text className="text-xs font-medium text-tertiary mb-2">List</Text>
            {map(selectedOrgTeams, (team) => (
              <Pressable
                key={team._id}
                className="flex-row items-center min-h-11 py-3 border-b border-line"
                onPress={() => void handlePlace(team._id)}
                accessibilityRole="button"
                accessibilityLabel={`Place on ${team.name}`}
              >
                <Text className="text-primary text-base">{team.name}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    </SlideUpPanel>
  )
}
