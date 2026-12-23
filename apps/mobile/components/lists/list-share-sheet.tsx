import { colors } from '@/lib/design-tokens'
import React, { useCallback, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, Switch, View } from 'react-native'
import { isEmpty, map } from 'lodash'
import { Copy, ExternalLink } from 'lucide-react-native'

import { SlideUpPanel } from '@/components/ui/slide-up-panel'
import { Text } from '@/components/ui/text'
import { useAcceptedContacts, useContactsOutbound, type ConvexContact } from '@/hooks/contacts'
import { useListShareHistory, useShareStateForList } from '@/hooks/listSharing'
import { useListShareChrome } from '@/hooks/useListShareChrome'
import { ICON_SIZE_SM } from '@/lib/constants'
import { resolveListShareChromeView } from '@karine/task-logic/share-chrome'

type Props = {
  visible: boolean
  teamId: string
  listName: string
  onDismiss: () => void
}

export function ListShareSheet({ visible, teamId, listName, onDismiss }: Props) {
  const { shareState } = useShareStateForList(teamId)
  const { history } = useListShareHistory(visible ? teamId : undefined)
  const { acceptedContacts, isLoading: isLoadingContacts } = useAcceptedContacts()
  const { contacts: allContacts } = useContactsOutbound()
  const chrome = useListShareChrome(teamId)

  const [isSharing, setIsSharing] = useState(false)
  const [isTogglingPublic, setIsTogglingPublic] = useState(false)

  const isPublic = shareState?.isPublic === true
  const grants = shareState?.grants ?? []

  const view = useMemo(
    () =>
      resolveListShareChromeView({
        grants,
        allContacts,
        acceptedContacts,
        localUrl: null,
        shareStateUrl: shareState?.publicUrl,
      }),
    [acceptedContacts, allContacts, grants, shareState?.publicUrl],
  )

  const handleShare = useCallback(
    async (contactId: ConvexContact['_id']) => {
      setIsSharing(true)
      try {
        await chrome.share(contactId)
      } finally {
        setIsSharing(false)
      }
    },
    [chrome],
  )

  const handleUnshare = useCallback(
    (shared: Parameters<typeof chrome.unshare>[0]) => {
      void chrome.unshare(shared)
    },
    [chrome],
  )

  const handleTogglePublic = useCallback(
    async (next: boolean) => {
      setIsTogglingPublic(true)
      try {
        if (next) {
          await chrome.enablePublicLink()
          return
        }
        await chrome.disablePublicLink()
      } finally {
        setIsTogglingPublic(false)
      }
    },
    [chrome],
  )

  const handleCopyLink = useCallback(() => {
    chrome.copyPublicLink(view.publicLinkUrl)
  }, [chrome, view.publicLinkUrl])

  const handleOpenLink = useCallback(() => {
    chrome.openPublicLink(view.publicLinkUrl)
  }, [chrome, view.publicLinkUrl])

  return (
    <SlideUpPanel visible={visible} onDismiss={onDismiss} heightFraction={0.75}>
      <View className="flex-1 px-5 pt-2 pb-4">
        <Text className="text-primary text-lg font-semibold mb-1">Share list</Text>
        <Text className="text-secondary text-sm mb-4 leading-relaxed">{listName}</Text>

        {!isEmpty(view.sharedContacts) ? (
          <>
            <Text className="text-xs font-medium text-tertiary mb-2">Shared with</Text>
            <View className="mb-4">
              {map(view.sharedContacts, (shared) => (
                <View
                  key={shared.grantId}
                  className="flex-row items-center justify-between min-h-11 py-2 border-b border-line"
                >
                  <Text className="text-primary text-base flex-1" numberOfLines={1}>
                    {shared.label}
                  </Text>
                  <Pressable
                    onPress={() => handleUnshare(shared)}
                    className="min-h-11 px-3 rounded-lg bg-danger/20 border border-danger justify-center"
                    accessibilityRole="button"
                    accessibilityLabel="Unshare"
                  >
                    <Text className="text-danger text-sm font-medium">Unshare</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        ) : null}

        <Text className="text-xs font-medium text-tertiary mb-2">Add contact</Text>
        {isLoadingContacts ? (
          <ActivityIndicator color={colors.accent} className="my-4" />
        ) : isEmpty(view.availableContacts) ? (
          <Text className="text-secondary text-sm mb-4 leading-relaxed">{view.emptyCopy}</Text>
        ) : (
          <View className="mb-4">
            {map(view.availableContacts, (contact) => (
              <Pressable
                key={contact._id}
                className="flex-row items-center justify-between min-h-11 py-2 border-b border-line"
                onPress={() => void handleShare(contact._id)}
                disabled={isSharing}
                accessibilityRole="button"
                accessibilityLabel={`Share with ${contact.inviteeEmail}`}
              >
                <Text className="text-primary text-base flex-1" numberOfLines={1}>
                  {contact.inviteeEmail}
                </Text>
                <Text className="text-sm" style={{ color: colors.accent }}>
                  Share
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        <View className="border-t border-line pt-4 mt-2">
          <View className="flex-row items-center justify-between min-h-11">
            <View className="flex-1 pr-3">
              <Text className="text-primary text-base font-semibold">Public link</Text>
              <Text className="text-secondary text-sm mt-0.5 leading-relaxed">
                Anyone with the link can view this list.
              </Text>
            </View>
            <Switch
              value={isPublic}
              onValueChange={(v) => void handleTogglePublic(v)}
              disabled={isTogglingPublic}
              trackColor={{ false: colors.textTertiary, true: colors.accent }}
              thumbColor={colors.text}
              accessibilityLabel="Public link"
            />
          </View>
          {isPublic ? (
            <View className="flex-row gap-2 mt-3">
              <Pressable
                className="flex-1 flex-row items-center justify-center gap-2 min-h-11 rounded-lg bg-selected border border-line"
                onPress={handleCopyLink}
                accessibilityRole="button"
                accessibilityLabel="Copy link"
              >
                <Copy size={ICON_SIZE_SM} color={colors.text} />
                <Text className="text-primary text-sm font-medium">Copy link</Text>
              </Pressable>
              <Pressable
                className="flex-1 flex-row items-center justify-center gap-2 min-h-11 rounded-lg bg-selected border border-line"
                onPress={handleOpenLink}
                accessibilityRole="button"
                accessibilityLabel="Open in browser"
              >
                <ExternalLink size={ICON_SIZE_SM} color={colors.text} />
                <Text className="text-primary text-sm font-medium">Open</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {!isEmpty(history) ? (
          <View className="border-t border-line pt-4 mt-4">
            <Text className="text-xs font-medium text-tertiary mb-2">History</Text>
            {map(history, (row) => (
              <Text key={row._id} className="text-secondary text-sm mb-1">
                {row.eventType === 'share' ? 'Shared' : 'Unshared'} · {new Date(row.createdAt).toLocaleString()}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    </SlideUpPanel>
  )
}
