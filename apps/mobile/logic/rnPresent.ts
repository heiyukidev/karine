import { get, map } from 'lodash'
import { Alert, Clipboard, Linking } from 'react-native'

export type RnPresentConfirmButton = {
  text: string
  style?: 'cancel' | 'default' | 'destructive'
  role: 'cancel' | 'confirm'
}

export type RnPresentConfirm = {
  title: string
  body: string
  buttons: RnPresentConfirmButton[]
}

export const presentAlert = (title: string, message: string) => {
  Alert.alert(title, message)
}

export const presentConfirm = (confirm: RnPresentConfirm): Promise<boolean> =>
  new Promise((resolve) => {
    Alert.alert(
      get(confirm, 'title'),
      get(confirm, 'body'),
      map(get(confirm, 'buttons'), (button) => ({
        text: get(button, 'text'),
        style: get(button, 'style'),
        onPress: () => resolve(get(button, 'role') === 'confirm'),
      })),
    )
  })

export const presentClipboard = (url: string) => {
  Clipboard.setString(url)
}

export const presentOpenUrl = (url: string) => {
  void Linking.openURL(url)
}
