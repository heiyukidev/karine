import { isEmpty, trim } from 'lodash'

/**
 * Archive and restore of a List, present→mutate: confirm (archive only), write, then a toast or
 * an error alert. The caller injects the write and decides where to go once it is done.
 */

const ERROR_TITLE = 'Error'

const COPY = {
  archive: { toast: 'List archived', error: 'Failed to archive list' },
  restore: { toast: 'List restored', error: 'Failed to restore list' },
} as const

export type ListArchiveChromeWrite = { kind: 'skip' } | { kind: 'done' }

export type ListArchiveConfirm = {
  title: string
  body: string
  buttons: { text: string; style: 'cancel' | 'destructive'; role: 'cancel' | 'confirm' }[]
}

export type ListArchivePresent = {
  alert: (title: string, message: string) => void
  confirm: (confirm: ListArchiveConfirm) => Promise<boolean>
  toast: (message: string) => void
}

export type ListArchiveChrome = {
  archiveList: (input: {
    teamId: string
    name: string
    write: (presented: { teamId: string }) => Promise<unknown>
  }) => Promise<ListArchiveChromeWrite>
  restoreList: (input: {
    teamId: string
    write: (presented: { teamId: string }) => Promise<unknown>
  }) => Promise<ListArchiveChromeWrite>
}

const SKIP: ListArchiveChromeWrite = { kind: 'skip' }
const DONE: ListArchiveChromeWrite = { kind: 'done' }

export const listArchiveConfirm = (name: string): ListArchiveConfirm => ({
  title: 'Archive List',
  body: `Archive "${trim(name)}"? Its tasks stay, and you can restore it from Lists.`,
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Archive', style: 'destructive', role: 'confirm' },
  ],
})

export const createListArchiveChrome = ({ present }: { present: ListArchivePresent }): ListArchiveChrome => {
  const run = async (
    teamId: string,
    write: (presented: { teamId: string }) => Promise<unknown>,
    copy: { toast: string; error: string },
  ): Promise<ListArchiveChromeWrite> => {
    try {
      await write({ teamId })
    } catch (err) {
      present.alert(ERROR_TITLE, err instanceof Error ? err.message : copy.error)
      return SKIP
    }
    present.toast(copy.toast)
    return DONE
  }

  return {
    archiveList: async ({ teamId, name, write }) => {
      const presented = trim(teamId)
      if (isEmpty(presented)) return SKIP
      if (!(await present.confirm(listArchiveConfirm(name)))) return SKIP
      return run(presented, write, COPY.archive)
    },
    restoreList: async ({ teamId, write }) => {
      const presented = trim(teamId)
      if (isEmpty(presented)) return SKIP
      return run(presented, write, COPY.restore)
    },
  }
}
