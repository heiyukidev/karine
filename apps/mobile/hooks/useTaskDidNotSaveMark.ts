import { useGlobalSearchParams } from 'expo-router'

import { useDeviceUserId } from '@/hooks/auth'
import { useDeviceCopyWatch, useScopedDeviceCopy } from '@/hooks/deviceCopy'
import { resolvedRouteParam } from '@/logic/routeParams'

/** True when this target (Task, List or Tag) has a Refused write in the org. Pending is quiet. */
export function useDidNotSaveMark(targetId: string, orgId?: string): boolean {
  const userId = useDeviceUserId()
  const { orgId: routeOrgId } = useGlobalSearchParams<{ orgId: string }>()
  const copy = useScopedDeviceCopy(userId, orgId ?? resolvedRouteParam(routeOrgId))
  return useDeviceCopyWatch(copy, { type: 'didNotSave', targetId })
}

/** True when this Task row has a Refused write (didn't-save mark). Pending is quiet. */
export function useTaskDidNotSaveMark(taskId: string): boolean {
  return useDidNotSaveMark(taskId)
}
