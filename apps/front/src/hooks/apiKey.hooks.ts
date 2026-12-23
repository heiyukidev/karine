import { computed } from 'vue'
import { useConvexMutation } from 'convex-vue'
import { api } from '@convex/api'
import { useReactiveConvexQuery } from '@/hooks/useReactiveConvexQuery'

export function useApiKeys() {
  const { data, isPending } = useReactiveConvexQuery(api.apiKeys.listForCurrentUser, {})
  const apiKeys = computed(() => data.value ?? [])
  return { apiKeys, isPending }
}

export function useCreateApiKey() {
  const { mutate } = useConvexMutation(api.apiKeys.createForCurrentUser)

  return async (args: { name: string; keyHash: string; keyPrefix: string; teamIds: string[] }) => {
    return await mutate(args)
  }
}

export function useRevokeApiKey() {
  const { mutate } = useConvexMutation(api.apiKeys.revokeForCurrentUser)

  return async (apiKeyId: string) => {
    await mutate({ apiKeyId })
  }
}
