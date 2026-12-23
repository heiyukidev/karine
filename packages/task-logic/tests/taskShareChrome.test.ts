import { assign, filter, get, map } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import * as taskShareExports from '../share-chrome'
import {
  createTaskShareChrome,
  resolveTaskShareChromeView,
  type TaskShareChromePorts,
  type TaskShareContact,
  type TaskShareMembership,
  type TaskSharePresent,
} from '../share-chrome'

describe('Task-share chrome public interface', () => {
  it('does not export runWrite (and does not re-export core helpers)', () => {
    const leakedHelpers = [
      'runWrite',
      'copyPublicLink',
      'openPublicLink',
      'resolveAvailableContacts',
      'SKIP',
      'DONE',
      'messageFromError',
    ]
    expect(filter(leakedHelpers, (name) => get(taskShareExports, name) !== undefined)).toEqual([])
  })
})

const memoryPorts = (overrides: Partial<TaskShareChromePorts> = {}): TaskShareChromePorts =>
  assign(
    {
      shareToContact: vi.fn(async () => undefined),
      unshareFromContact: vi.fn(async () => undefined),
      unshareFromUser: vi.fn(async () => undefined),
      setTaskPublicLink: vi.fn(async ({ isPublic }: { isPublic: boolean }) => ({
        publicUrl: isPublic ? 'https://karine.invalid/p/token' : null,
      })),
    },
    overrides,
  )

const memoryPresent = (overrides: Partial<TaskSharePresent> = {}): TaskSharePresent =>
  assign(
    {
      alert: vi.fn(),
      confirm: vi.fn(async () => true),
      toast: vi.fn(),
      clipboard: vi.fn(),
      openUrl: vi.fn(),
    },
    overrides,
  )

const UNSHARE_CONFIRM = {
  title: 'Unshare',
  body: 'Remove this contact from the shared task?',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Unshare', style: 'destructive', role: 'confirm' },
  ],
}

const DISABLE_PUBLIC_CONFIRM = {
  title: 'Disable public link?',
  body: 'Anyone with the current link will no longer be able to view this task.',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Disable', style: 'destructive', role: 'confirm' },
  ],
}

describe('createTaskShareChrome share', () => {
  it('toasts after sharing a contact to the bound task', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = createTaskShareChrome({ taskId: 'task_1', ports, present })

    expect(await chrome.share('c_ada')).toEqual({ kind: 'done' })
    expect(ports.shareToContact).toHaveBeenCalledWith({ taskId: 'task_1', contactId: 'c_ada' })
    expect(present.toast).toHaveBeenCalledWith('Task shared')
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('alerts share failure with the write message or fallback', async () => {
    const present = memoryPresent()
    expect(
      await createTaskShareChrome({
        taskId: 'task_1',
        ports: memoryPorts({
          shareToContact: vi.fn(async () => {
            throw new Error('already shared')
          }),
        }),
        present,
      }).share('c_ada'),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Share failed', 'already shared')
    expect(present.toast).not.toHaveBeenCalled()

    const fallbackPresent = memoryPresent()
    expect(
      await createTaskShareChrome({
        taskId: 'task_1',
        ports: memoryPorts({
          shareToContact: vi.fn(async () => {
            throw 'x'
          }),
        }),
        present: fallbackPresent,
      }).share('c_ada'),
    ).toEqual({ kind: 'skip' })
    expect(fallbackPresent.alert).toHaveBeenCalledWith('Share failed', 'Unable to share task.')
  })
})

describe('createTaskShareChrome unshare confirm', () => {
  it('presents unshare confirm and does not write when declined', async () => {
    const ports = memoryPorts()
    const present = memoryPresent({ confirm: vi.fn(async () => false) })

    expect(await createTaskShareChrome({ taskId: 'task_1', ports, present }).unshare({ userId: 'u_ada' })).toEqual({
      kind: 'skip',
    })
    expect(present.confirm).toHaveBeenCalledWith(UNSHARE_CONFIRM)
    expect(ports.unshareFromContact).not.toHaveBeenCalled()
    expect(ports.unshareFromUser).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
  })

  it('unshares via contact id when present, otherwise via user id', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = createTaskShareChrome({ taskId: 'task_1', ports, present })

    expect(await chrome.unshare({ contactId: 'c_ada', userId: 'u_ada' })).toEqual({ kind: 'done' })
    expect(present.confirm).toHaveBeenCalledWith(UNSHARE_CONFIRM)
    expect(ports.unshareFromContact).toHaveBeenCalledWith({ taskId: 'task_1', contactId: 'c_ada' })
    expect(ports.unshareFromUser).not.toHaveBeenCalled()
    expect(present.toast).toHaveBeenCalledWith('Contact removed')

    expect(await chrome.unshare({ userId: 'u_orphan' })).toEqual({ kind: 'done' })
    expect(ports.unshareFromUser).toHaveBeenCalledWith({ taskId: 'task_1', userId: 'u_orphan' })
  })

  it('alerts unshare failure', async () => {
    const present = memoryPresent()
    expect(
      await createTaskShareChrome({
        taskId: 'task_1',
        ports: memoryPorts({
          unshareFromUser: vi.fn(async () => {
            throw new Error('denied')
          }),
        }),
        present,
      }).unshare({ userId: 'u_1' }),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Error', 'denied')
    expect(present.toast).not.toHaveBeenCalled()
  })
})

describe('createTaskShareChrome public link', () => {
  it('enables the public link and toasts', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = createTaskShareChrome({ taskId: 'task_1', ports, present })

    expect(await chrome.enablePublicLink()).toEqual({ kind: 'done' })
    expect(ports.setTaskPublicLink).toHaveBeenCalledWith({ taskId: 'task_1', isPublic: true })
    expect(present.toast).toHaveBeenCalledWith('Public link enabled')
  })

  it('presents disable confirm and does not write when declined', async () => {
    const ports = memoryPorts()
    const present = memoryPresent({ confirm: vi.fn(async () => false) })

    expect(await createTaskShareChrome({ taskId: 'task_1', ports, present }).disablePublicLink()).toEqual({
      kind: 'skip',
    })
    expect(present.confirm).toHaveBeenCalledWith(DISABLE_PUBLIC_CONFIRM)
    expect(ports.setTaskPublicLink).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
  })

  it('disables the public link after confirm', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    expect(await createTaskShareChrome({ taskId: 'task_1', ports, present }).disablePublicLink()).toEqual({
      kind: 'done',
    })
    expect(present.confirm).toHaveBeenCalledWith(DISABLE_PUBLIC_CONFIRM)
    expect(ports.setTaskPublicLink).toHaveBeenCalledWith({ taskId: 'task_1', isPublic: false })
    expect(present.toast).toHaveBeenCalledWith('Public link disabled')
  })

  it('alerts public-link write failures', async () => {
    const enablePresent = memoryPresent()
    expect(
      await createTaskShareChrome({
        taskId: 'task_1',
        ports: memoryPorts({
          setTaskPublicLink: vi.fn(async () => {
            throw new Error('not owner')
          }),
        }),
        present: enablePresent,
      }).enablePublicLink(),
    ).toEqual({ kind: 'skip' })
    expect(enablePresent.alert).toHaveBeenCalledWith('Error', 'not owner')

    const disablePresent = memoryPresent()
    expect(
      await createTaskShareChrome({
        taskId: 'task_1',
        ports: memoryPorts({
          setTaskPublicLink: vi.fn(async () => {
            throw 'x'
          }),
        }),
        present: disablePresent,
      }).disablePublicLink(),
    ).toEqual({ kind: 'skip' })
    expect(disablePresent.alert).toHaveBeenCalledWith('Error', 'Unable to update public link.')
  })

  it('copies a public url to the clipboard and stays skip without one', () => {
    const present = memoryPresent()
    const chrome = createTaskShareChrome({ taskId: 'task_1', ports: memoryPorts(), present })

    expect(chrome.copyPublicLink('https://karine.invalid/p/token')).toEqual({ kind: 'done' })
    expect(present.clipboard).toHaveBeenCalledWith('https://karine.invalid/p/token')
    expect(present.toast).toHaveBeenCalledWith('Link copied')

    expect(chrome.copyPublicLink(null)).toEqual({ kind: 'skip' })
    expect(present.openUrl).not.toHaveBeenCalled()

    expect(chrome.openPublicLink('https://karine.invalid/p/token')).toEqual({ kind: 'done' })
    expect(present.openUrl).toHaveBeenCalledWith('https://karine.invalid/p/token')
    expect(chrome.openPublicLink(null)).toEqual({ kind: 'skip' })
  })
})

describe('resolveTaskShareChromeView', () => {
  const ada: TaskShareContact = {
    _id: 'c_ada',
    inviteeUserId: 'u_ada',
    inviteeEmail: 'ada@example.com',
    status: 'accepted',
  }
  const bee: TaskShareContact = {
    _id: 'c_bee',
    inviteeUserId: 'u_bee',
    inviteeEmail: 'bee@example.com',
    status: 'accepted',
  }
  const pending: TaskShareContact = {
    _id: 'c_pending',
    inviteeUserId: 'u_pending',
    inviteeEmail: 'pending@example.com',
    status: 'pending',
  }
  const memberships: TaskShareMembership[] = [{ _id: 'm_ada', userId: 'u_ada', myDoneAt: 1 }]

  it('lists already-shared contacts with labels, and available contacts that are not on the task', () => {
    const view = resolveTaskShareChromeView({
      memberships,
      allContacts: [ada, bee, pending],
      acceptedContacts: [ada, bee],
      localUrl: null,
      siteBaseUrl: 'https://karine.invalid',
      token: undefined,
    })

    expect(view.sharedContacts).toEqual([
      {
        membershipId: 'm_ada',
        userId: 'u_ada',
        contactId: 'c_ada',
        label: 'ada@example.com',
        myDoneAt: 1,
      },
    ])
    expect(map(view.availableContacts, (contact) => contact._id)).toEqual(['c_bee'])
  })

  it('falls back to Contact when a membership has no matching accepted contact', () => {
    const view = resolveTaskShareChromeView({
      memberships: [{ _id: 'm_x', userId: 'u_ghost' }],
      allContacts: [ada],
      acceptedContacts: [ada],
      localUrl: null,
      siteBaseUrl: 'https://karine.invalid',
      token: undefined,
    })

    expect(view.sharedContacts).toEqual([
      {
        membershipId: 'm_x',
        userId: 'u_ghost',
        contactId: undefined,
        label: 'Contact',
        myDoneAt: undefined,
      },
    ])
  })

  it('explains empty share chrome as no contacts vs already shared', () => {
    expect(
      resolveTaskShareChromeView({
        memberships: [],
        allContacts: [],
        acceptedContacts: [],
        localUrl: null,
        siteBaseUrl: 'https://karine.invalid',
        token: undefined,
      }).emptyCopy,
    ).toBe('Add contacts in Settings to share tasks.')
    expect(
      resolveTaskShareChromeView({
        memberships,
        allContacts: [ada],
        acceptedContacts: [ada],
        localUrl: null,
        siteBaseUrl: 'https://karine.invalid',
        token: undefined,
      }).emptyCopy,
    ).toBe('All contacts already have access.')
  })

  it('prefers the local url, else site base + /p/ + token', () => {
    expect(
      resolveTaskShareChromeView({
        memberships: [],
        allContacts: [],
        acceptedContacts: [],
        localUrl: 'https://local/p/x',
        siteBaseUrl: 'https://karine.invalid/',
        token: 'tok',
      }).publicLinkUrl,
    ).toBe('https://local/p/x')
    expect(
      resolveTaskShareChromeView({
        memberships: [],
        allContacts: [],
        acceptedContacts: [],
        localUrl: null,
        siteBaseUrl: 'https://karine.invalid/',
        token: 'tok',
      }).publicLinkUrl,
    ).toBe('https://karine.invalid/p/tok')
    expect(
      resolveTaskShareChromeView({
        memberships: [],
        allContacts: [],
        acceptedContacts: [],
        localUrl: null,
        siteBaseUrl: 'https://karine.invalid',
        token: 'tok',
      }).publicLinkUrl,
    ).toBe('https://karine.invalid/p/tok')
    expect(
      resolveTaskShareChromeView({
        memberships: [],
        allContacts: [],
        acceptedContacts: [],
        localUrl: null,
        siteBaseUrl: 'https://karine.invalid',
        token: undefined,
      }).publicLinkUrl,
    ).toBeNull()
  })
})
