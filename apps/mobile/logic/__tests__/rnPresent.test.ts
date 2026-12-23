import { find, get, map } from 'lodash'
import { Alert, Clipboard, Linking } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  Clipboard: { setString: vi.fn() },
  Linking: { openURL: vi.fn() },
}))

import { presentAlert, presentClipboard, presentConfirm, presentOpenUrl } from '../rnPresent'

type AlertButton = { text?: string; style?: string; onPress?: () => void }

const lastAlertButtons = (): AlertButton[] => {
  const call = get(vi.mocked(Alert.alert).mock.calls, 0)
  return get(call, 2) as AlertButton[]
}

const unshareConfirm = {
  title: 'Unshare',
  body: 'Remove this contact from the shared task?',
  buttons: [
    { text: 'Cancel', style: 'cancel' as const, role: 'cancel' as const },
    { text: 'Unshare', style: 'destructive' as const, role: 'confirm' as const },
  ],
}

describe('RN present adapter', () => {
  beforeEach(() => {
    vi.mocked(Alert.alert).mockReset()
  })

  it('presentAlert shows the title and message', () => {
    presentAlert('Could not save', 'Try again')

    expect(Alert.alert).toHaveBeenCalledWith('Could not save', 'Try again')
    expect(get(vi.mocked(Alert.alert).mock.calls, 'length')).toBe(1)
  })

  it('presentConfirm maps title, body, and buttons and resolves true on confirm', async () => {
    const confirmed = presentConfirm(unshareConfirm)
    const call = get(vi.mocked(Alert.alert).mock.calls, 0)

    expect(get(call, 0)).toBe('Unshare')
    expect(get(call, 1)).toBe('Remove this contact from the shared task?')
    expect(map(lastAlertButtons(), (button) => ({ text: get(button, 'text'), style: get(button, 'style') }))).toEqual([
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unshare', style: 'destructive' },
    ])

    find(lastAlertButtons(), (button) => get(button, 'text') === 'Unshare')?.onPress?.()
    await expect(confirmed).resolves.toBe(true)
  })

  it('presentConfirm resolves false when the cancel button is pressed', async () => {
    const confirmed = presentConfirm(unshareConfirm)

    find(lastAlertButtons(), (button) => get(button, 'text') === 'Cancel')?.onPress?.()
    await expect(confirmed).resolves.toBe(false)
  })

  it('presentClipboard writes the url', () => {
    presentClipboard('https://karine.invalid/p/token')

    expect(Clipboard.setString).toHaveBeenCalledWith('https://karine.invalid/p/token')
  })

  it('presentOpenUrl opens the url', () => {
    presentOpenUrl('https://karine.invalid/p/token')

    expect(Linking.openURL).toHaveBeenCalledWith('https://karine.invalid/p/token')
  })
})
