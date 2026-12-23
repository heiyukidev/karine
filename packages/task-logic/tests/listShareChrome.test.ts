import { assign, filter, get, map } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import * as listShareExports from '../share-chrome'
import {
  createListShareChrome,
  resolveListShareChromeView,
  type ListShareChromePorts,
  type ListShareContact,
  type ListShareGrant,
  type ListSharePresent,
} from '../share-chrome'

describe('List-share chrome public interface', () => {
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
    expect(filter(leakedHelpers, (name) => get(listShareExports, name) !== undefined)).toEqual([])
  })
})

const memoryPorts = (overrides: Partial<ListShareChromePorts> = {}): ListShareChromePorts =>
  assign(
    {
      shareListToContact: vi.fn(async () => undefined),
      unshareListFromContact: vi.fn(async () => undefined),
      unshareListFromUser: vi.fn(async () => undefined),
      setListPublicLink: vi.fn(async ({ isPublic }: { isPublic: boolean }) => ({
        publicUrl: isPublic ? 'https://karine.invalid/l/token' : null,
      })),
    },
    overrides,
  )

const memoryPresent = (overrides: Partial<ListSharePresent> = {}): ListSharePresent =>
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
  body: 'Remove this contact from the shared list?',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Unshare', style: 'destructive', role: 'confirm' },
  ],
}

const DISABLE_PUBLIC_CONFIRM = {
  title: 'Disable public link?',
  body: 'Anyone with the current link will no longer be able to view this list.',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Disable', style: 'destructive', role: 'confirm' },
  ],
}

describe('createListShareChrome share', () => {
  it('toasts after sharing a contact to the bound list', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = createListShareChrome({ teamId: 'team_1', ports, present })

    expect(await chrome.share('c_ada')).toEqual({ kind: 'done' })
    expect(ports.shareListToContact).toHaveBeenCalledWith({ teamId: 'team_1', contactId: 'c_ada' })
    expect(present.toast).toHaveBeenCalledWith('List shared')
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('alerts share failure with the write message or fallback', async () => {
    const present = memoryPresent()
    expect(
      await createListShareChrome({
        teamId: 'team_1',
        ports: memoryPorts({
          shareListToContact: vi.fn(async () => {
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
      await createListShareChrome({
        teamId: 'team_1',
        ports: memoryPorts({
          shareListToContact: vi.fn(async () => {
            throw 'x'
          }),
        }),
        present: fallbackPresent,
      }).share('c_ada'),
    ).toEqual({ kind: 'skip' })
    expect(fallbackPresent.alert).toHaveBeenCalledWith('Share failed', 'Unable to share list.')
  })

  it('shows the ConvexError payload and hides a redacted Server Error', async () => {
    const present = memoryPresent()
    const told = new Error(
      '[CONVEX M(listSharing:shareListToContact)] [Request ID: abc] Uncaught ConvexError: Contact must be a member of this organization\n  Called by client',
    )
    Object.assign(told, { data: 'Contact must be a member of this organization' })

    expect(
      await createListShareChrome({
        teamId: 'team_1',
        ports: memoryPorts({
          shareListToContact: vi.fn(async () => {
            throw told
          }),
        }),
        present,
      }).share('c_ada'),
    ).toEqual({ kind: 'skip' })
    expect(present.alert).toHaveBeenCalledWith('Share failed', 'Contact must be a member of this organization')

    const redactedPresent = memoryPresent()
    expect(
      await createListShareChrome({
        teamId: 'team_1',
        ports: memoryPorts({
          shareListToContact: vi.fn(async () => {
            throw new Error('[CONVEX M(listSharing:shareListToContact)] [Request ID: abc] Server Error')
          }),
        }),
        present: redactedPresent,
      }).share('c_ada'),
    ).toEqual({ kind: 'skip' })
    expect(redactedPresent.alert).toHaveBeenCalledWith('Share failed', 'Unable to share list.')
  })
})

describe('createListShareChrome unshare confirm', () => {
  it('presents unshare confirm and does not write when declined', async () => {
    const ports = memoryPorts()
    const present = memoryPresent({ confirm: vi.fn(async () => false) })

    expect(await createListShareChrome({ teamId: 'team_1', ports, present }).unshare({ userId: 'u_ada' })).toEqual({
      kind: 'skip',
    })
    expect(present.confirm).toHaveBeenCalledWith(UNSHARE_CONFIRM)
    expect(ports.unshareListFromContact).not.toHaveBeenCalled()
    expect(ports.unshareListFromUser).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
  })

  it('unshares via contact id when present, otherwise via user id', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = createListShareChrome({ teamId: 'team_1', ports, present })

    expect(await chrome.unshare({ contactId: 'c_ada', userId: 'u_ada' })).toEqual({ kind: 'done' })
    expect(present.confirm).toHaveBeenCalledWith(UNSHARE_CONFIRM)
    expect(ports.unshareListFromContact).toHaveBeenCalledWith({ teamId: 'team_1', contactId: 'c_ada' })
    expect(ports.unshareListFromUser).not.toHaveBeenCalled()
    expect(present.toast).toHaveBeenCalledWith('Contact removed')

    expect(await chrome.unshare({ userId: 'u_orphan' })).toEqual({ kind: 'done' })
    expect(ports.unshareListFromUser).toHaveBeenCalledWith({ teamId: 'team_1', userId: 'u_orphan' })
  })

  it('alerts unshare failure', async () => {
    const present = memoryPresent()
    expect(
      await createListShareChrome({
        teamId: 'team_1',
        ports: memoryPorts({
          unshareListFromUser: vi.fn(async () => {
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

describe('createListShareChrome public link', () => {
  it('enables the public link and toasts', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const chrome = createListShareChrome({ teamId: 'team_1', ports, present })

    expect(await chrome.enablePublicLink()).toEqual({ kind: 'done' })
    expect(ports.setListPublicLink).toHaveBeenCalledWith({ teamId: 'team_1', isPublic: true })
    expect(present.toast).toHaveBeenCalledWith('Public link enabled')
  })

  it('presents disable confirm and does not write when declined', async () => {
    const ports = memoryPorts()
    const present = memoryPresent({ confirm: vi.fn(async () => false) })

    expect(await createListShareChrome({ teamId: 'team_1', ports, present }).disablePublicLink()).toEqual({
      kind: 'skip',
    })
    expect(present.confirm).toHaveBeenCalledWith(DISABLE_PUBLIC_CONFIRM)
    expect(ports.setListPublicLink).not.toHaveBeenCalled()
    expect(present.toast).not.toHaveBeenCalled()
  })

  it('disables the public link after confirm', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    expect(await createListShareChrome({ teamId: 'team_1', ports, present }).disablePublicLink()).toEqual({
      kind: 'done',
    })
    expect(present.confirm).toHaveBeenCalledWith(DISABLE_PUBLIC_CONFIRM)
    expect(ports.setListPublicLink).toHaveBeenCalledWith({ teamId: 'team_1', isPublic: false })
    expect(present.toast).toHaveBeenCalledWith('Public link disabled')
  })

  it('alerts public-link write failures', async () => {
    const enablePresent = memoryPresent()
    expect(
      await createListShareChrome({
        teamId: 'team_1',
        ports: memoryPorts({
          setListPublicLink: vi.fn(async () => {
            throw new Error('not owner')
          }),
        }),
        present: enablePresent,
      }).enablePublicLink(),
    ).toEqual({ kind: 'skip' })
    expect(enablePresent.alert).toHaveBeenCalledWith('Error', 'not owner')

    const disablePresent = memoryPresent()
    expect(
      await createListShareChrome({
        teamId: 'team_1',
        ports: memoryPorts({
          setListPublicLink: vi.fn(async () => {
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
    const chrome = createListShareChrome({ teamId: 'team_1', ports: memoryPorts(), present })

    expect(chrome.copyPublicLink('https://karine.invalid/l/token')).toEqual({ kind: 'done' })
    expect(present.clipboard).toHaveBeenCalledWith('https://karine.invalid/l/token')
    expect(present.toast).toHaveBeenCalledWith('Link copied')

    expect(chrome.copyPublicLink(null)).toEqual({ kind: 'skip' })
    expect(present.openUrl).not.toHaveBeenCalled()

    expect(chrome.openPublicLink('https://karine.invalid/l/token')).toEqual({ kind: 'done' })
    expect(present.openUrl).toHaveBeenCalledWith('https://karine.invalid/l/token')
    expect(chrome.openPublicLink(null)).toEqual({ kind: 'skip' })
  })
})

describe('resolveListShareChromeView', () => {
  const ada: ListShareContact = {
    _id: 'c_ada',
    inviteeUserId: 'u_ada',
    inviteeEmail: 'ada@example.com',
    status: 'accepted',
  }
  const bee: ListShareContact = {
    _id: 'c_bee',
    inviteeUserId: 'u_bee',
    inviteeEmail: 'bee@example.com',
    status: 'accepted',
  }
  const pending: ListShareContact = {
    _id: 'c_pending',
    inviteeUserId: 'u_pending',
    inviteeEmail: 'pending@example.com',
    status: 'pending',
  }
  const grants: ListShareGrant[] = [{ _id: 'g_ada', userId: 'u_ada' }]

  it('lists already-shared contacts with labels, and available contacts that are not on the list', () => {
    const view = resolveListShareChromeView({
      grants,
      allContacts: [ada, bee, pending],
      acceptedContacts: [ada, bee],
      localUrl: null,
      shareStateUrl: undefined,
    })

    expect(view.sharedContacts).toEqual([
      {
        grantId: 'g_ada',
        userId: 'u_ada',
        contactId: 'c_ada',
        label: 'ada@example.com',
      },
    ])
    expect(map(view.availableContacts, (contact) => contact._id)).toEqual(['c_bee'])
  })

  it('falls back to Contact when a grant has no matching accepted contact', () => {
    const view = resolveListShareChromeView({
      grants: [{ _id: 'g_x', userId: 'u_ghost' }],
      allContacts: [ada],
      acceptedContacts: [ada],
      localUrl: null,
      shareStateUrl: undefined,
    })

    expect(view.sharedContacts).toEqual([
      {
        grantId: 'g_x',
        userId: 'u_ghost',
        contactId: undefined,
        label: 'Contact',
      },
    ])
  })

  it('explains empty share chrome as no contacts vs already shared', () => {
    expect(
      resolveListShareChromeView({
        grants: [],
        allContacts: [],
        acceptedContacts: [],
        localUrl: null,
        shareStateUrl: undefined,
      }).emptyCopy,
    ).toBe('Add contacts in Settings to share lists.')
    expect(
      resolveListShareChromeView({
        grants,
        allContacts: [ada],
        acceptedContacts: [ada],
        localUrl: null,
        shareStateUrl: undefined,
      }).emptyCopy,
    ).toBe('All contacts already have access.')
  })

  it('prefers the local url, then the share-state url', () => {
    expect(
      resolveListShareChromeView({
        grants: [],
        allContacts: [],
        acceptedContacts: [],
        localUrl: 'https://local',
        shareStateUrl: 'https://state',
      }).publicLinkUrl,
    ).toBe('https://local')
    expect(
      resolveListShareChromeView({
        grants: [],
        allContacts: [],
        acceptedContacts: [],
        localUrl: null,
        shareStateUrl: 'https://state',
      }).publicLinkUrl,
    ).toBe('https://state')
    expect(
      resolveListShareChromeView({
        grants: [],
        allContacts: [],
        acceptedContacts: [],
        localUrl: null,
        shareStateUrl: undefined,
      }).publicLinkUrl,
    ).toBeNull()
  })
})
