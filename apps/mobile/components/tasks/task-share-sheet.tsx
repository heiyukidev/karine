import { colors } from '@/lib/design-tokens'
import React, { useCallback, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, Switch, View } from 'react-native'
import { get, isEmpty, map } from 'lodash'
import { Check, Copy, ExternalLink } from 'lucide-react-native'

import { SlideUpPanel } from '@/components/ui/slide-up-panel'
import { Text } from '@/components/ui/text'
import { useAcceptedContacts, useContactsOutbound, type ConvexContact } from '@/hooks/contacts'
import { type ShareState } from '@/hooks/taskSharing'
import { type ConvexTask } from '@/hooks/tasks'
import { useTaskShareChrome } from '@/hooks/useTaskShareChrome'
import { ICON_SIZE_SM } from '@/lib/constants'
import { resolveTaskShareChromeView } from '@karine/task-logic/share-chrome'

type Props = {
  visible: boolean
  task: ConvexTask
  shareState: ShareState | null | undefined
  isOwner: boolean
  onDismiss: () => void
}

export function TaskShareSheet({ visible, task, shareState, isOwner, onDismiss }: Props) {
  const { acceptedContacts, isLoading: isLoadingContacts } = useAcceptedContacts()
  const { contacts: allContacts } = useContactsOutbound()
  const chrome = useTaskShareChrome(get(task, '_id'))

  const [isSharing, setIsSharing] = useState(false)
  const [isTogglingPublic, setIsTogglingPublic] = useState(false)

  const isPublic = get(task, 'isPublic') === true
  const siteBaseUrl = process.env.EXPO_PUBLIC_SITE_URL ?? 'https://karine.invalid'
  const memberships = get(shareState, 'memberships') ?? []
  const publicToken = get(task, 'publicToken')

  const { sharedContacts, availableContacts, emptyCopy, publicLinkUrl } = useMemo(
    () =>
      resolveTaskShareChromeView({
        memberships,
        allContacts,
        acceptedContacts,
        localUrl: null,
        siteBaseUrl,
        token: isPublic ? publicToken : undefined,
      }),
    [acceptedContacts, allContacts, isPublic, memberships, publicToken, siteBaseUrl],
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
    chrome.copyPublicLink(publicLinkUrl)
  }, [chrome, publicLinkUrl])

  const handleOpenLink = useCallback(() => {
    chrome.openPublicLink(publicLinkUrl)
  }, [chrome, publicLinkUrl])

  if (!isOwner) return null

  return (
    <SlideUpPanel visible={visible} onDismiss={onDismiss} heightFraction={0.72}>
      <View className="flex-1 px-5 pt-2 pb-4">
        <Text className="text-primary text-lg font-semibold mb-4">Share task</Text>

        <Text className="text-xs font-medium text-tertiary mb-2">Add contact</Text>
        {isLoadingContacts ? (
          <ActivityIndicator color={colors.accent} className="my-4" />
        ) : isEmpty(availableContacts) ? (
          <Text className="text-secondary text-sm mb-4 leading-relaxed">{emptyCopy}</Text>
        ) : (
          <View className="mb-4">
            {map(availableContacts, (contact) => (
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
                <Text className="text-sm" style={{ color: colors.accentText }}>
                  Share
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {!isEmpty(sharedContacts) ? (
          <>
            <Text className="text-xs font-medium text-tertiary mb-2 mt-2">
              Delegates ({get(shareState, 'myDoneCount') ?? 0}/{get(shareState, 'totalDelegateCount') ?? 0} done)
            </Text>
            <View className="mb-4">
              {map(sharedContacts, (shared) => (
                <View
                  key={shared.membershipId}
                  className="flex-row items-center justify-between min-h-11 py-2 border-b border-line"
                >
                  <View className="flex-1 min-w-0">
                    <Text className="text-primary text-base" numberOfLines={1}>
                      {shared.label}
                    </Text>
                    {shared.myDoneAt ? (
                      <View className="flex-row items-center gap-1 mt-0.5">
                        <Check size={ICON_SIZE_SM} color={colors.accent} />
                        <Text className="text-secondary text-sm">My Done</Text>
                      </View>
                    ) : null}
                  </View>
                  <Pressable
                    onPress={() => handleUnshare(shared)}
                    className="min-h-9 px-3 rounded-lg bg-danger/20 border border-danger justify-center"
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

        <View className="border-t border-line pt-4 mt-2">
          <View className="flex-row items-center justify-between min-h-11">
            <View className="flex-1 pr-3">
              <Text className="text-primary text-base font-semibold">Public link</Text>
              <Text className="text-secondary text-sm mt-0.5 leading-relaxed">
                Anyone with the link can view this task.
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
      </View>
    </SlideUpPanel>
  )
}
