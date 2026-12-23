import React from 'react'
import { Redirect, useGlobalSearchParams } from 'expo-router'
import { castArray, head } from 'lodash'
import { getHabitsRoute } from '@/logic/routes'

// Old links opened a Series Habit here; Habits now live on the ledger.
export default function HabitDetailRedirect() {
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string | string[] }>()
  return <Redirect href={getHabitsRoute(head(castArray(rawOrgId)) ?? '')} />
}
