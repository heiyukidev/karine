import { trim } from 'lodash'
import { useMemo } from 'react'

import { committed, useOrgDeviceCopy } from '@/hooks/deviceCopy'
import { useCatalogWatch, useShownCatalog } from '@/hooks/liveLoad'

export type { ConvexTag } from '@/hooks/liveLoad'

/** Tags for pickers and screen titles: the server's while Convex answers for the caller, the Device copy's otherwise. */
export const useTags = () => {
  const { rows, isLoading } = useShownCatalog('tags')
  return useMemo(() => ({ tags: rows, isLoading }), [isLoading, rows])
}

/**
 * Tags drawer read, as the Device copy shows it: the server's rows (the copy's while the server
 * has not answered), unsent Create ids, Pending edits and deletes.
 */
export const useDrawerTags = () => {
  const { rows, isLoading } = useCatalogWatch('tags')
  return { tags: rows, isLoading }
}

export function useUpdateTag() {
  const copy = useOrgDeviceCopy()
  return (args: { tagId: string; title?: string; color?: string; status?: string }) =>
    committed(
      copy.write({
        type: 'editTag',
        tagId: trim(args.tagId),
        patch: {
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.color !== undefined ? { color: args.color } : {}),
          ...(args.status !== undefined ? { status: args.status } : {}),
        },
      }),
    )
}

export function useDeleteTag() {
  const copy = useOrgDeviceCopy()
  return (args: { tagId: string }) => committed(copy.write({ type: 'deleteTag', tagId: trim(args.tagId) }))
}
