import { colors } from '@/lib/design-tokens'
import React, { useState, useCallback, useEffect, useMemo } from 'react'
import {
  SafeAreaView,
  View,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native'
import { useUser } from '@clerk/clerk-expo'
import { useGlobalSearchParams, useRouter } from 'expo-router'
import { castArray, get, head } from 'lodash'
import { ChevronRight, Users } from 'lucide-react-native'
import { Field } from '@/components/forms/Field'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import type { ReviewTimes } from '@karine/types/catch-up'
import { ReviewTimesCard } from '@/components/settings/review-times-card'
import { useReviewSeason } from '@/hooks/auth'
import { useSettingsChrome } from '@/hooks/useSettingsChrome'
import { SignedOutNotice } from '@/components/SignedOutNotice'
import { StackBackButton } from '@/components/navigation/StackBackButton'
import { jumpToOrgTab } from '@/logic/orgEntry'
import { ICON_SIZE } from '@/lib/constants'

export default function Settings() {
  const router = useRouter()
  const { orgId: rawOrgId } = useGlobalSearchParams<{ orgId: string }>()
  const orgId = head(castArray(rawOrgId)) ?? ''
  const { user, isLoaded: isUserLoaded } = useUser()
  const chrome = useSettingsChrome()

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)
  const reviewSeason = useReviewSeason()
  const [isUpdatingReviewTimes, setIsUpdatingReviewTimes] = useState(false)

  useEffect(() => {
    if (user) {
      setFirstName(get(user, 'firstName', '') ?? '')
      setLastName(get(user, 'lastName', '') ?? '')
    }
  }, [user])

  const saved = useMemo(
    () => (user ? { firstName: get(user, 'firstName'), lastName: get(user, 'lastName') } : null),
    [user],
  )
  const hasChanges = chrome.hasProfileChanges({ firstName, lastName, saved })

  const handleSave = useCallback(async () => {
    setIsSaving(true)
    try {
      await chrome.saveProfile({ firstName, lastName, saved })
    } finally {
      setIsSaving(false)
    }
  }, [chrome, firstName, lastName, saved])

  const handleSignOut = useCallback(async () => {
    setIsSigningOut(true)
    try {
      await chrome.signOut()
    } finally {
      setIsSigningOut(false)
    }
  }, [chrome])

  const handleDeleteAccount = useCallback(async () => {
    setIsDeletingAccount(true)
    try {
      await chrome.deleteAccount()
    } finally {
      setIsDeletingAccount(false)
    }
  }, [chrome])

  const handleReviewTimesChange = useCallback(
    async (patch: Partial<ReviewTimes>) => {
      setIsUpdatingReviewTimes(true)
      try {
        await chrome.setReviewTimes(patch)
      } finally {
        setIsUpdatingReviewTimes(false)
      }
    },
    [chrome],
  )

  if (!isUserLoaded) {
    return (
      <SafeAreaView className="flex-1 bg-app">
        <View className="flex-1 justify-center items-center">
          <ActivityIndicator size="large" color={colors.text} />
        </View>
      </SafeAreaView>
    )
  }

  if (!user) {
    return <SignedOutNotice message="You're signed out. Sign in to sync your changes." />
  }

  return (
    <SafeAreaView className="flex-1 bg-app">
      <View className="flex-row items-center px-3 min-h-[52px]">
        <StackBackButton onPress={() => jumpToOrgTab('(tasks)')} />
        <Text className="flex-1 text-center text-base font-semibold text-primary mr-11">Settings</Text>
      </View>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView className="flex-1" contentContainerClassName="px-5 py-6" keyboardShouldPersistTaps="handled">
          <View className="items-center mb-8">
            {get(user, 'imageUrl') ? (
              <Image
                source={{ uri: get(user, 'imageUrl') }}
                className="w-24 h-24 rounded-full mb-4"
                accessibilityLabel="Profile photo"
              />
            ) : (
              <View className="w-24 h-24 rounded-full mb-4 bg-selected justify-center items-center">
                <Text className="text-primary text-2xl font-semibold">
                  {`${get(user, 'firstName[0]', '')}${get(user, 'lastName[0]', '')}`.toUpperCase() || '?'}
                </Text>
              </View>
            )}
            <Text className="text-primary text-xl font-semibold">{get(user, 'fullName', '')}</Text>
            <Text className="text-secondary text-sm mt-1">{get(user, 'primaryEmailAddress.emailAddress', '')}</Text>
          </View>

          {reviewSeason ? (
            <ReviewTimesCard
              reviewTimes={reviewSeason.reviewTimes}
              onChange={handleReviewTimesChange}
              disabled={isUpdatingReviewTimes}
            />
          ) : null}

          <TouchableOpacity
            className="bg-card rounded-lg p-5 mb-6 flex-row items-center min-h-11"
            onPress={() =>
              router.push({
                pathname: '/org/[orgId]/settings/contacts',
                params: { orgId },
              })
            }
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Contacts"
          >
            <Users size={ICON_SIZE} color={colors.textSecondary} />
            <View className="flex-1 ml-3">
              <Text className="text-primary text-base font-semibold">Contacts</Text>
              <Text className="text-secondary text-sm mt-0.5 leading-relaxed">
                Manage contacts, invites, and share notifications.
              </Text>
            </View>
            <ChevronRight size={ICON_SIZE} color={colors.textSecondary} />
          </TouchableOpacity>

          <View className="bg-card rounded-lg p-5 mb-6">
            <Text className="text-primary text-base font-semibold mb-4">Edit Profile</Text>

            <Field label="First Name" className="mb-4">
              <Input
                value={firstName}
                onChangeText={setFirstName}
                placeholder="First name"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="words"
                autoCorrect={false}
                accessibilityLabel="First name"
              />
            </Field>

            <Field label="Last Name" className="mb-4">
              <Input
                value={lastName}
                onChangeText={setLastName}
                placeholder="Last name"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="words"
                autoCorrect={false}
                accessibilityLabel="Last name"
              />
            </Field>

            <TouchableOpacity
              className={`rounded-lg min-h-[44px] justify-center items-center ${
                hasChanges && !isSaving ? 'bg-accent' : 'bg-active'
              }`}
              onPress={handleSave}
              disabled={!hasChanges || isSaving}
              activeOpacity={0.7}
              accessibilityLabel="Save changes"
              accessibilityRole="button"
            >
              {isSaving ? (
                <ActivityIndicator size="small" color={colors.text} />
              ) : (
                <Text className="text-primary text-base font-semibold">Save Changes</Text>
              )}
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            className="bg-danger/20 border border-danger rounded-lg min-h-[52px] justify-center items-center"
            onPress={handleSignOut}
            disabled={isSigningOut}
            activeOpacity={0.7}
            accessibilityLabel="Sign out"
            accessibilityRole="button"
          >
            {isSigningOut ? (
              <ActivityIndicator size="small" color={colors.danger} />
            ) : (
              <Text className="text-danger text-base font-semibold">Sign Out</Text>
            )}
          </TouchableOpacity>

          <View className="mt-8">
            <Text className="text-secondary text-sm mb-3">
              Deleting your account removes your data for good. Tasks in Lists you share move to another member.
            </Text>
            <TouchableOpacity
              className="border border-danger rounded-lg min-h-[52px] justify-center items-center"
              onPress={handleDeleteAccount}
              disabled={isDeletingAccount}
              activeOpacity={0.7}
              accessibilityLabel="Delete account"
              accessibilityRole="button"
            >
              {isDeletingAccount ? (
                <ActivityIndicator size="small" color={colors.danger} />
              ) : (
                <Text className="text-danger text-base font-semibold">Delete Account</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
