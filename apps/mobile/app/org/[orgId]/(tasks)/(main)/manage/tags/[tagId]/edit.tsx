import { colors } from '@/lib/design-tokens'
import React, { useState, useCallback, useEffect, useRef } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import { useRouter, useGlobalSearchParams, Stack } from 'expo-router'
import { find, map, trim } from 'lodash'
import { Check } from 'lucide-react-native'

import { Text } from '@/components/ui/text'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useDrawerTags, useUpdateTag } from '@/hooks/tags'
import { cn } from '@/lib/utils'
import { PRESET_COLORS } from '@/lib/tag-colors'
import { createManageSaveChrome } from '@karine/task-logic/manage-save-chrome'
import { leaveRoute } from '@/logic/leaveRoute'

export default function EditTagScreen() {
  const router = useRouter()
  const { orgId, tagId } = useGlobalSearchParams<{ orgId: string; tagId: string }>()
  const { tags } = useDrawerTags()
  const updateTag = useUpdateTag()
  const tag = find(tags, (t) => t._id === tagId) ?? null

  const [title, setTitle] = useState('')
  const [color, setColor] = useState(PRESET_COLORS[0])
  const [saving, setSaving] = useState(false)
  const hasSeeded = useRef(false)

  useEffect(() => {
    if (tag && !hasSeeded.current) {
      hasSeeded.current = true
      setTitle(tag.title)
      if (tag.color) setColor(tag.color)
    }
  }, [tag])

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
        mode: 'edit',
        orgId: orgId ?? '',
        title,
        tagId: tagId ?? '',
        write: ({ title: nextTitle, tagId: nextTagId }) => updateTag({ tagId: nextTagId, title: nextTitle, color }),
      })
    } finally {
      setSaving(false)
    }
  }, [title, color, orgId, tagId, updateTag, router])

  if (!tag) {
    return (
      <View className="flex-1 bg-app items-center justify-center">
        <Text className="text-secondary">Loading...</Text>
      </View>
    )
  }

  return (
    <ScrollView className="flex-1 bg-app px-4 py-6">
      <Stack.Screen options={{ title: 'Edit Tag' }} />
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
        <Button onPress={handleSubmit} disabled={!trim(title) || saving}>
          <Text>{saving ? 'Saving...' : 'Save Changes'}</Text>
        </Button>
      </View>
    </ScrollView>
  )
}
