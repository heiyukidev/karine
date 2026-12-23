import { colors } from '@/lib/design-tokens'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  View,
} from 'react-native'
import { useGlobalSearchParams, useRouter } from 'expo-router'
import { castArray, head, isEmpty, map } from 'lodash'
import { ArrowLeft } from 'lucide-react-native'

import { Field } from '@/components/forms/Field'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { useMe, type ShareUpdateChannel } from '@/hooks/auth'
import { useContactsInboundPending, useContactsOutbound, type ConvexContact } from '@/hooks/contacts'
import { useContactsChrome } from '@/hooks/useContactsChrome'
import { resolveContactsChromeView } from '@karine/task-logic/contacts-chrome'

function ContactRow({ title, subtitle, actions }: { title: string; subtitle?: string; actions: React.ReactNode }) {
  return (
    <View className="flex-row items-center justify-between py-3 border-b border-line min-h-11 gap-3">
      <View className="flex-1 min-w-0">
        <Text className="text-primary text-base" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text className="text-secondary text-sm mt-0.5" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View className="flex-row gap-2 shrink-0">{actions}</View>
    </View>
  )
}

function ActionButton({
  label,
  onPress,
  variant = 'default',
  disabled,
}: {
  label: string
  onPress: () => void
  variant?: 'default' | 'destructive' | 'primary'
  disabled?: boolean
}) {
  const bg =
    variant === 'destructive'
      ? 'bg-danger/20 border-danger'
      : variant === 'primary'
        ? 'bg-accent'
        : 'bg-selected border-line'
  const textColor = variant === 'destructive' ? 'text-danger' : 'text-primary'

  return (
    <Pressable
      className={`min-h-9 px-3 rounded-lg border justify-center items-center ${bg} ${disabled ? 'opacity-50' : ''}`}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text className={`text-sm font-medium ${textColor}`}>{label}</Text>
    </Pressable>
  )
}

export default function ContactsSettingsScreen() {
  const router = useRouter()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string }>()
  const orgId = head(castArray(rawOrgId)) ?? ''

  const { contacts, isLoading: isLoadingOutbound } = useContactsOutbound()
  const { pending, isLoading: isLoadingInbound } = useContactsInboundPending()
  const chrome = useContactsChrome()
  const me = useMe()

  const [email, setEmail] = useState('')
  const [isInviting, setIsInviting] = useState(false)
  const [shareChannel, setShareChannel] = useState<ShareUpdateChannel>('push')
  const [isUpdatingChannel, setIsUpdatingChannel] = useState(false)

  useEffect(() => {
    if (me?.shareUpdateChannel) {
      setShareChannel(me.shareUpdateChannel)
    }
  }, [me?.shareUpdateChannel])

  const { accepted, outboundPending, refused, channelOptions } = useMemo(
    () => resolveContactsChromeView({ contacts }),
    [contacts],
  )

  const handleInvite = useCallback(async () => {
    setIsInviting(true)
    try {
      const outcome = await chrome.invite(email)
      if (outcome.kind === 'done') {
        setEmail('')
      }
    } finally {
      setIsInviting(false)
    }
  }, [chrome, email])

  const handleAccept = useCallback(
    async (contactId: ConvexContact['_id']) => {
      await chrome.accept(contactId)
    },
    [chrome],
  )

  const handleRefuse = useCallback(
    async (contactId: ConvexContact['_id']) => {
      await chrome.refuse(contactId)
    },
    [chrome],
  )

  const handleRemove = useCallback(
    (contactId: ConvexContact['_id'], label: string) => {
      void chrome.remove(contactId, label)
    },
    [chrome],
  )

  const handleChannelChange = useCallback(
    async (channel: ShareUpdateChannel) => {
      setShareChannel(channel)
      setIsUpdatingChannel(true)
      try {
        await chrome.setChannel(channel)
      } finally {
        setIsUpdatingChannel(false)
      }
    },
    [chrome],
  )

  const isLoading = isLoadingOutbound || isLoadingInbound

  return (
    <SafeAreaView className="flex-1 bg-app">
      <View className="flex-row items-center px-3 py-2 border-b border-line min-h-[52px]">
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace(`/org/${orgId}/settings`))}
          hitSlop={8}
          className="min-h-11 min-w-11 justify-center"
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <ArrowLeft size={24} color={colors.text} />
        </Pressable>
        <Text className="flex-1 text-center text-base font-semibold text-primary mr-11">Contacts</Text>
      </View>

      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView className="flex-1" contentContainerClassName="px-5 py-6" keyboardShouldPersistTaps="handled">
          {isLoading ? (
            <ActivityIndicator size="large" color={colors.accent} className="mt-8" />
          ) : (
            <>
              {!isEmpty(pending) ? (
                <View className="bg-card rounded-lg p-5 mb-6">
                  <Text className="text-primary text-base font-semibold mb-3">Pending invites</Text>
                  {map(pending, (row) => (
                    <ContactRow
                      key={row._id}
                      title={row.inviterDisplayName}
                      subtitle="Wants to connect as a contact"
                      actions={
                        <>
                          <ActionButton label="Accept" variant="primary" onPress={() => void handleAccept(row._id)} />
                          <ActionButton
                            label="Refuse"
                            variant="destructive"
                            onPress={() => void handleRefuse(row._id)}
                          />
                        </>
                      }
                    />
                  ))}
                </View>
              ) : null}

              <View className="bg-card rounded-lg p-5 mb-6">
                <Text className="text-primary text-base font-semibold mb-3">Add contact</Text>
                <Field label="Email">
                  <Input
                    value={email}
                    onChangeText={setEmail}
                    placeholder="name@example.com"
                    placeholderTextColor={colors.textSecondary}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    accessibilityLabel="Contact email"
                  />
                </Field>
                <Pressable
                  className={`mt-4 rounded-lg min-h-11 justify-center items-center ${isInviting ? 'bg-active' : 'bg-accent'}`}
                  onPress={() => void handleInvite()}
                  disabled={isInviting}
                  accessibilityRole="button"
                  accessibilityLabel="Send invite"
                >
                  {isInviting ? (
                    <ActivityIndicator size="small" color={colors.text} />
                  ) : (
                    <Text className="text-primary text-base font-semibold">Send invite</Text>
                  )}
                </Pressable>
              </View>

              <View className="bg-card rounded-lg p-5 mb-6">
                <Text className="text-primary text-base font-semibold mb-1">Share update notifications</Text>
                <Text className="text-secondary text-sm mb-4 leading-relaxed">
                  How you want to be notified when someone updates a shared task.
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {map(channelOptions, (opt) => (
                    <Pressable
                      key={opt.value}
                      className={`min-h-11 px-4 rounded-lg border justify-center ${
                        shareChannel === opt.value ? 'bg-accent/20 border-accent' : 'bg-selected border-line'
                      }`}
                      style={
                        shareChannel === opt.value
                          ? { backgroundColor: colors.accentSubtle, borderColor: colors.accent }
                          : undefined
                      }
                      onPress={() => void handleChannelChange(opt.value)}
                      disabled={isUpdatingChannel}
                      accessibilityRole="button"
                      accessibilityState={{ selected: shareChannel === opt.value }}
                      accessibilityLabel={opt.label}
                    >
                      <Text
                        className="text-base"
                        style={{ color: shareChannel === opt.value ? colors.accent : colors.text }}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              {!isEmpty(accepted) ? (
                <View className="bg-card rounded-lg p-5 mb-6">
                  <Text className="text-primary text-base font-semibold mb-3">Contacts</Text>
                  {map(accepted, (contact) => (
                    <ContactRow
                      key={contact._id}
                      title={contact.inviteeEmail}
                      actions={
                        <ActionButton
                          label="Remove"
                          variant="destructive"
                          onPress={() => handleRemove(contact._id, contact.inviteeEmail)}
                        />
                      }
                    />
                  ))}
                </View>
              ) : null}

              {!isEmpty(outboundPending) ? (
                <View className="bg-card rounded-lg p-5 mb-6">
                  <Text className="text-primary text-base font-semibold mb-3">Outbound pending</Text>
                  {map(outboundPending, (contact) => (
                    <ContactRow
                      key={contact._id}
                      title={contact.inviteeEmail}
                      subtitle="Awaiting acceptance"
                      actions={
                        <>
                          <ActionButton label="Resend" onPress={() => void chrome.resend(contact._id)} />
                          <ActionButton
                            label="Cancel"
                            variant="destructive"
                            onPress={() => void chrome.cancel(contact._id)}
                          />
                        </>
                      }
                    />
                  ))}
                </View>
              ) : null}

              {!isEmpty(refused) ? (
                <View className="bg-card rounded-lg p-5 mb-6">
                  <Text className="text-primary text-base font-semibold mb-3">Refused</Text>
                  {map(refused, (contact) => (
                    <ContactRow
                      key={contact._id}
                      title={contact.inviteeEmail}
                      subtitle={contact.cooldownLabel}
                      actions={
                        <ActionButton
                          label="Remove"
                          variant="destructive"
                          onPress={() => handleRemove(contact._id, contact.inviteeEmail)}
                        />
                      }
                    />
                  ))}
                </View>
              ) : null}

              {isEmpty(accepted) && isEmpty(outboundPending) && isEmpty(refused) && isEmpty(pending) ? (
                <Text className="text-secondary text-base text-center mt-4 leading-relaxed">
                  No contacts yet. Invite someone by email to share tasks with them.
                </Text>
              ) : null}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
