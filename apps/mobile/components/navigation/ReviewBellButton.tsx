import { colors } from '@/lib/design-tokens'
import React, { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { castArray, head } from 'lodash'
import { Bell } from 'lucide-react-native'
import { useGlobalSearchParams, useRouter } from 'expo-router'
import { useReviewPicker } from '@/hooks/useReviewPicker'
import { reviewBellA11y, resolveReviewPickRoute, type ReviewPickerRow } from '@/logic/review'
import { ReviewPickerSheet } from '@/components/review/ReviewPickerSheet'

/** Header bell: badges the in-season Review's card count and opens the Review picker. */
export function ReviewBellButton() {
  const router = useRouter()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string }>()
  const orgId = head(castArray(rawOrgId))
  const { rows, badge } = useReviewPicker(orgId)
  const [pickerOpen, setPickerOpen] = useState(false)

  const pick = (row: ReviewPickerRow) => {
    const route = resolveReviewPickRoute(orgId, row)
    if (!route) return
    setPickerOpen(false)
    router.push(route)
  }

  return (
    <>
      <Pressable
        onPress={() => setPickerOpen(true)}
        hitSlop={8}
        className="mr-2 min-h-11 min-w-11 justify-center items-center"
        {...reviewBellA11y(badge)}
      >
        <View className="relative">
          <Bell size={22} color={colors.text} />
          {badge ? (
            <View className="absolute -top-1 -right-1 min-w-[18px] h-[18px] rounded-full bg-accent items-center justify-center px-0.5">
              <Text className="text-xs text-primary font-semibold leading-none">{badge}</Text>
            </View>
          ) : null}
        </View>
      </Pressable>
      <ReviewPickerSheet visible={pickerOpen} rows={rows} onPick={pick} onDismiss={() => setPickerOpen(false)} />
    </>
  )
}
