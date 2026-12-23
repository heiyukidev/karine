import { colors } from '@/lib/design-tokens'
import React, { useCallback, useMemo } from 'react'
import { BottomSheetBackdrop, BottomSheetModal, BottomSheetScrollView } from '@gorhom/bottom-sheet'
import { concat, filter, includes, intersection, map, without } from 'lodash'
import { Text, View, Switch, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { ConvexTeam } from '@/hooks/team'
import { useUpdateCatchUpExcludedTeams } from '@/hooks/catchUp'

export const nextCatchUpExcludedTeamIds = ({
  orgTeamIds,
  excludedTeamIds,
  teamId,
  included,
}: {
  orgTeamIds: string[]
  excludedTeamIds: string[]
  teamId: string
  included: boolean
}): string[] => {
  const orgExcluded = intersection(excludedTeamIds, orgTeamIds)
  return included ? without(orgExcluded, teamId) : concat(orgExcluded, teamId)
}

const sheetStyles = StyleSheet.create({
  background: { backgroundColor: colors.bgCard },
  indicator: { backgroundColor: colors.textTertiary },
})

interface Props {
  sheetRef: React.RefObject<BottomSheetModal | null>
  orgId: string
  teams: ConvexTeam[]
  excludedTeamIds: string[]
}

export default function CatchUpSettings({ sheetRef, orgId, teams, excludedTeamIds }: Props) {
  const { bottom } = useSafeAreaInsets()
  const updateExcluded = useUpdateCatchUpExcludedTeams()

  const orgTeams = useMemo(() => filter(teams, (t) => t.orgId === orgId), [teams, orgId])

  const renderBackdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop {...props} disappearsOnIndex={-1} appearsOnIndex={0} pressBehavior="close" />
    ),
    [],
  )

  const setTeamIncluded = useCallback(
    async (teamId: string, included: boolean) => {
      await updateExcluded({
        orgId,
        excludedTeamIds: nextCatchUpExcludedTeamIds({
          orgTeamIds: map(orgTeams, '_id'),
          excludedTeamIds,
          teamId,
          included,
        }),
      })
    },
    [orgTeams, excludedTeamIds, orgId, updateExcluded],
  )

  return (
    <BottomSheetModal
      ref={sheetRef}
      enableDynamicSizing
      maxDynamicContentSize={560}
      stackBehavior="push"
      backdropComponent={renderBackdrop}
      backgroundStyle={sheetStyles.background}
      handleIndicatorStyle={sheetStyles.indicator}
    >
      <BottomSheetScrollView contentContainerStyle={{ paddingBottom: bottom + 24, paddingHorizontal: 16 }}>
        <Text className="text-base text-primary font-semibold mb-4">Teams in Review</Text>
        <Text className="text-sm text-secondary mb-4">Turn off teams you don&apos;t want to see in Review.</Text>
        {map(orgTeams, (team) => {
          const included = !includes(excludedTeamIds, team._id)
          return (
            <View key={team._id} className="flex-row items-center justify-between py-3 border-b border-line min-h-11">
              <Text className="text-base text-primary flex-1 pr-3" numberOfLines={1}>
                {team.name}
              </Text>
              <Switch
                value={included}
                onValueChange={(v) => setTeamIncluded(team._id, v)}
                trackColor={{ false: colors.textTertiary, true: colors.accent }}
                thumbColor={colors.text}
              />
            </View>
          )
        })}
      </BottomSheetScrollView>
    </BottomSheetModal>
  )
}
