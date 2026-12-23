import { useTags } from '@/hooks/tags'
import { tagTint } from '@/lib/design-tokens'
import React, { useMemo } from 'react'
import { View, Text } from 'react-native'
import { find } from 'lodash'

interface Props {
  tagId: string
}

const TagComponent: React.FC<Props> = ({ tagId }) => {
  const { tags, isLoading } = useTags()

  const tag = useMemo(() => {
    if (isLoading) {
      return { color: '', title: 'loading…' }
    }
    return find(tags, (t) => t._id === tagId) ?? null
  }, [tags, tagId, isLoading])

  if (!tag) return null

  return (
    <View style={{ backgroundColor: tagTint(tag.color) }} className="rounded-full px-2 m-0.5 py-0.5">
      <Text className="text-xs font-medium text-primary">{tag.title}</Text>
    </View>
  )
}

export default TagComponent
