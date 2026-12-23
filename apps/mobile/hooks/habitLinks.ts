import { useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { api } from '@convex/api'
import type { Id } from '@convex/dataModel'
import type { HabitLedgerRow } from '@/hooks/habitLedger'
import { useClockQuery } from '@/hooks/queryClock'
import { createHabitLedgerWriter } from '@/logic/habitLedger'
import { presentAlert } from '@/logic/rnPresent'

const LINK_WRITE_KEY = 'habitLink'

/** The Task side of the thread: its links and the checks its Complete wrote. Empty for anyone but the Task owner. */
export const useTaskHabitThread = (taskId: string, orgId: string) => {
  const links = useQuery(api.habitLinks.linksForTask, taskId ? { taskId } : 'skip')
  const checks = useQuery(api.habitLinks.checksForTask, taskId ? { taskId } : 'skip')
  const habits = useClockQuery(api.habitLedger.ledger, taskId && orgId ? { orgId: orgId as Id<'orgs'> } : 'skip')
  const ledger: HabitLedgerRow[] = habits ?? []
  return { links: links ?? [], checks: checks ?? [], habits: ledger }
}

export const useHabitLinksForHabit = (habitId: Id<'habits'>) => ({
  links: useQuery(api.habitLinks.linksForHabit, { habitId }) ?? [],
})

/** Link, Count, Unlink, and Undo from the thread; one write at a time, a refusal shows its copy. */
export const useHabitLinkWrites = () => {
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(() => new Set())
  const write = useMemo(() => createHabitLedgerWriter({ onPendingChange: setPendingKeys, presentAlert }), [])
  const link = useMutation(api.habitLinks.link)
  const setCounting = useMutation(api.habitLinks.setCounting)
  const unlink = useMutation(api.habitLinks.unlink)
  const undo = useMutation(api.habitLedger.undo)

  return {
    link: (taskId: string, habitId: string) =>
      write(LINK_WRITE_KEY, () => link({ taskId, habitId: habitId as Id<'habits'> })),
    setCounting: (linkId: string, counting: boolean) =>
      write(LINK_WRITE_KEY, () => setCounting({ linkId: linkId as Id<'habitLinks'>, counting })),
    unlink: (linkId: string) => write(LINK_WRITE_KEY, () => unlink({ linkId: linkId as Id<'habitLinks'> })),
    undoCheck: (habitId: string, checkId: string) =>
      write(LINK_WRITE_KEY, () => undo({ habitId: habitId as Id<'habits'>, checkId: checkId as Id<'habitChecks'> })),
    isPending: pendingKeys.has(LINK_WRITE_KEY),
  }
}
