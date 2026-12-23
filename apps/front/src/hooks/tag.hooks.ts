import { computed, toValue, type MaybeRef } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { map } from 'lodash'

import { api } from '@convex/api'
import type { Tag } from '@/types/Tag'
import { getEmptyTag } from '@/logic/empty'
import { tagFromConvexRow } from '@/logic/fromConvexRow'
import { TagStatus } from '@karine/types'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export function useCreateTag() {
  const { mutate } = useConvexMutation(api.tags.createForCurrentUser)

  return async (input: { teamId: string; title: string; color?: string }) => {
    const result = await mutate({
      teamId: input.teamId,
      title: input.title,
      color: input.color,
    })
    return tagFromConvexRow(result)
  }
}

export function useUpdateTag() {
  const { mutate } = useConvexMutation(api.tags.updateForCurrentUser)

  return async (id: string, tag: Omit<Tag, 'id'>) => {
    const result = await mutate({
      tagId: id,
      title: tag.title,
      color: tag.color,
      status: tag.status,
    })
    return tagFromConvexRow(result)
  }
}

export function useTags(
  filters: MaybeRef<TagsFilters> = {
    status: TagStatus.active,
  },
) {
  const { data, isPending, error } = useReactiveConvexQuery(
    api.tags.listForCurrentUser,
    computed(() => ({
      title: toValue(filters)?.title,
      status: toValue(filters)?.status,
    })),
    {
      transform: (result) => map(result, tagFromConvexRow),
    },
  )

  return { data, isPending, error }
}

export function useGetTag(id?: string) {
  const { data } = useReactiveConvexQuery(
    api.tags.getForCurrentUser,
    computed(() => (id ? { tagId: id } : 'skip')),
    {
      transform: (result): Tag => {
        if (!result) return getEmptyTag()
        return tagFromConvexRow(result)
      },
      onError: (err: Error) => {
        console.error('Error fetching tag:', err)
      },
    },
  )

  const tagData = computed(() => data.value ?? getEmptyTag())

  return { data: tagData }
}

export function useArchiveTag() {
  const { mutate } = useConvexMutation(api.tags.archiveForCurrentUser)

  return async (id: string) => {
    await mutate({ tagId: id })
  }
}

export function useDeleteTag() {
  const { mutate } = useConvexMutation(api.tags.deleteForCurrentUser)

  return async (id: string) => {
    await mutate({ tagId: id })
  }
}

export interface TagsFilters {
  title?: string
  status?: TagStatus
}
