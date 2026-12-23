import React, { useEffect, useState, useCallback, useRef } from 'react'
import { View, ActivityIndicator } from 'react-native'
import { useSignIn, useSSO, useAuth } from '@clerk/clerk-expo'
import * as AuthSession from 'expo-auth-session'
import * as WebBrowser from 'expo-web-browser'
import { useConvexAuth, useMutation, useQuery } from 'convex/react'
import { api } from '@convex/api'
import { router, type Href } from 'expo-router'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { Button } from '@/components/ui/button'
import { find } from 'lodash'
import { useWarmUpBrowser } from '@/hooks/useWarmUpBrowser'
import { useConvexSocketDown } from '@/hooks/useConvexSocketDown'
import { markResumeIntent } from '@/logic/orgEntry'
import { getDeviceCopy } from '@/logic/deviceCopy.expo'
import { inboxListHref, inboxTeamForOrg, resolveOfflineOrgOpen } from '@/logic/offlineOrgOpen'
import { TasksHaveNotLoaded } from '@/components/tasks/TasksHaveNotLoaded'
import { useConvexSignIn } from '@/components/ConvexSignInProvider'
import { ConvexSignInFailedNotice } from '@/components/ConvexSignInFailedNotice'
import { colors } from '@/lib/design-tokens'
import {
  clerkErrorMessage,
  emailCodeFactor,
  passwordSignInStep,
  type EmailCodeStep,
  type PasswordSignInResult,
} from '@/logic/passwordSignInStep'

export default function Index() {
  useWarmUpBrowser()

  const { isLoaded: clerkLoaded, isSignedIn, userId } = useAuth()
  const { signIn, setActive, isLoaded } = useSignIn()
  const { startSSOFlow } = useSSO()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [emailCodeStep, setEmailCodeStep] = useState<EmailCodeStep | null>(null)
  const [emailCode, setEmailCode] = useState('')
  const [codeResend, setCodeResend] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [isLoggingIn, setIsLoggingIn] = useState(false)
  const [isGoogleLoggingIn, setIsGoogleLoggingIn] = useState(false)
  const [hasSynced, setHasSynced] = useState(false)
  const pendingOAuthResumeIntentRef = useRef(false)
  const routedHrefRef = useRef<string | null>(null)
  const socketDown = useConvexSocketDown()
  const { isLoading: convexAuthLoading, isAuthenticated: convexAuthenticated } = useConvexAuth()
  const convexSignIn = useConvexSignIn()
  const convexSignedIn = !!isSignedIn && convexAuthenticated

  const syncUser = useMutation(api.users.syncForCurrentUser)
  const userProfile = useQuery(api.users.getCurrentUserProfile, convexSignedIn ? {} : 'skip')
  const session = getDeviceCopy().session
  const copyUserId = userId ?? session.lastUser()?.userId ?? null
  const lastOrg = copyUserId ? session.lastOrg(copyUserId) : null
  const profileTeam = userProfile?.teams?.length
    ? ((lastOrg ? inboxTeamForOrg(userProfile.teams, lastOrg.orgId) : undefined) ??
      find(userProfile.teams, (team) => !team.isDeletable) ??
      userProfile.teams[0])
    : undefined
  const profile = profileTeam ? { orgId: profileTeam.orgId, inboxTeamId: profileTeam._id } : null
  const open = resolveOfflineOrgOpen({
    clerkLoaded,
    userId: userId ?? null,
    socketDown,
    profile,
    lastOrg,
    convexSignInFailed: !!isSignedIn && !convexAuthLoading && !convexAuthenticated && convexSignIn.tokenFetchFailed,
  })

  useEffect(() => {
    if (!convexSignedIn || hasSynced) return
    let timeoutId: ReturnType<typeof setTimeout> | null = null
    let cancelled = false

    const doSync = async () => {
      try {
        await syncUser({})
        if (!cancelled) setHasSynced(true)
      } catch {
        timeoutId = setTimeout(async () => {
          if (cancelled) return
          try {
            await syncUser({})
            if (!cancelled) setHasSynced(true)
          } catch (retryErr) {
            console.warn('User sync failed after retry:', retryErr)
          }
        }, 1000)
      }
    }
    doSync()

    return () => {
      cancelled = true
      if (timeoutId) clearTimeout(timeoutId)
    }
  }, [convexSignedIn, hasSynced, syncUser])

  const openOrgId = open.type === 'inbox' ? open.orgId : null
  const openInboxTeamId = open.type === 'inbox' ? open.inboxTeamId : null

  const profileOrgId = profile?.orgId ?? null
  const profileInboxTeamId = profile?.inboxTeamId ?? null

  useEffect(() => {
    if (!openOrgId) return
    const href = openInboxTeamId ? inboxListHref(openOrgId, openInboxTeamId) : `/org/${openOrgId}`
    if (userId && profileOrgId && profileInboxTeamId) {
      getDeviceCopy().session.rememberOrg({ userId, orgId: profileOrgId, inboxTeamId: profileInboxTeamId })
    }
    if (routedHrefRef.current === href) return
    routedHrefRef.current = href
    if (pendingOAuthResumeIntentRef.current) {
      markResumeIntent()
      pendingOAuthResumeIntentRef.current = false
    }
    router.replace(href as Href)
  }, [openOrgId, openInboxTeamId, profileOrgId, profileInboxTeamId, userId])

  const finishSignIn = useCallback(
    async (result: PasswordSignInResult) => {
      const step = passwordSignInStep(result)
      if (step.type === 'done') {
        await setActive?.({ session: step.sessionId })
      } else if (step.type === 'email-code') {
        await signIn?.prepareSecondFactor(emailCodeFactor(step))
        setEmailCodeStep(step)
      } else {
        setError(step.message)
      }
    },
    [signIn, setActive],
  )

  const handleLogin = useCallback(async () => {
    if (!isLoaded || !signIn) return
    setError('')
    setIsLoggingIn(true)

    try {
      await finishSignIn(await signIn.create({ identifier: email, password }))
    } catch (err) {
      setError(clerkErrorMessage(err, 'Login failed'))
    } finally {
      setIsLoggingIn(false)
    }
  }, [isLoaded, signIn, email, password, finishSignIn])

  const handleEmailCode = useCallback(async () => {
    if (!isLoaded || !signIn) return
    setError('')
    setIsLoggingIn(true)

    try {
      await finishSignIn(await signIn.attemptSecondFactor({ strategy: 'email_code', code: emailCode }))
    } catch (err) {
      setError(clerkErrorMessage(err, 'Code check failed'))
    } finally {
      setIsLoggingIn(false)
    }
  }, [isLoaded, signIn, emailCode, finishSignIn])

  const resendEmailCode = useCallback(async () => {
    if (!isLoaded || !signIn || !emailCodeStep || codeResend === 'sending') return
    setError('')
    setCodeResend('sending')
    try {
      await signIn.prepareSecondFactor(emailCodeFactor(emailCodeStep))
      setEmailCode('')
      setCodeResend('sent')
    } catch (err) {
      setError(clerkErrorMessage(err, "Couldn't send a new code"))
      setCodeResend('idle')
    }
  }, [isLoaded, signIn, emailCodeStep, codeResend])

  const leaveEmailCode = useCallback(() => {
    setEmailCodeStep(null)
    setEmailCode('')
    setCodeResend('idle')
    setError('')
  }, [])

  const handleGoogleLogin = useCallback(async () => {
    if (!isLoaded || !startSSOFlow) return
    setError('')
    setIsGoogleLoggingIn(true)

    try {
      const { createdSessionId, signUp } = await startSSOFlow({
        strategy: 'oauth_google',
        redirectUrl: AuthSession.makeRedirectUri({ scheme: 'karinearchive', path: 'callback' }),
      })

      if (createdSessionId) {
        pendingOAuthResumeIntentRef.current = true
        await setActive({ session: createdSessionId })
      } else if (signUp?.createdSessionId) {
        pendingOAuthResumeIntentRef.current = true
        await setActive({ session: signUp.createdSessionId })
      } else {
        setError('Google sign-in incomplete. Please try again.')
      }
    } catch (err: any) {
      pendingOAuthResumeIntentRef.current = false
      const message = err?.errors?.[0]?.longMessage ?? err?.message ?? 'Google login failed'
      setError(message)
    } finally {
      await WebBrowser.dismissBrowser().catch(() => {})
      setIsGoogleLoggingIn(false)
    }
  }, [isLoaded, startSSOFlow, setActive])

  if (open.type === 'not-loaded') {
    return <TasksHaveNotLoaded />
  }

  if (open.type === 'convex-sign-in-failed') {
    return <ConvexSignInFailedNotice />
  }

  if (open.type !== 'sign-in') {
    return (
      <View className="flex items-center justify-center h-full bg-app">
        <ActivityIndicator size="large" color={colors.text} />
        <Text className="text-primary mt-4">Loading your workspace...</Text>
      </View>
    )
  }

  return (
    <View className="flex items-center h-full bg-app">
      <View className="flex-none m-auto">
        <View>
          {emailCodeStep ? (
            <View className="m-4">
              <Text className="text-primary mb-2">
                We emailed a code to {emailCodeStep.sentTo ?? email}. Enter it to finish signing in.
              </Text>
              <Input
                value={emailCode}
                onChangeText={setEmailCode}
                autoCapitalize="none"
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                placeholder="Code"
              />
            </View>
          ) : (
            <>
              <View className="m-4">
                <Input
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="Email"
                />
              </View>
              <View className="m-4">
                <Input
                  value={password}
                  onChangeText={setPassword}
                  autoCapitalize="none"
                  secureTextEntry
                  placeholder="Password"
                />
              </View>
            </>
          )}

          {error ? (
            <View className="mx-4">
              <Text className="text-danger text-sm">{error}</Text>
            </View>
          ) : null}

          <View className="m-4">
            <Button
              variant="default"
              onPress={emailCodeStep ? handleEmailCode : handleLogin}
              disabled={isLoggingIn || isGoogleLoggingIn}
            >
              <Text>{isLoggingIn ? 'Signing in...' : emailCodeStep ? 'Verify' : 'Login'}</Text>
            </Button>
          </View>

          {emailCodeStep ? (
            <View className="mx-4 gap-3">
              {codeResend === 'sent' ? (
                <Text className="text-center text-secondary text-sm">
                  New code sent. Use the code from the latest email.
                </Text>
              ) : null}
              <Text
                className="text-center underline text-primary"
                onPress={codeResend === 'sending' ? undefined : resendEmailCode}
              >
                {codeResend === 'sending' ? 'Sending a new code...' : 'Send a new code'}
              </Text>
              <Text className="text-center underline text-primary" onPress={leaveEmailCode}>
                Use a different account
              </Text>
            </View>
          ) : null}

          <View className="flex-row items-center mx-4 my-2">
            <View className="flex-1 h-px bg-active" />
            <Text className="text-secondary text-sm mx-3">or</Text>
            <View className="flex-1 h-px bg-active" />
          </View>

          <View className="m-4">
            <Button variant="outline" onPress={handleGoogleLogin} disabled={isLoggingIn || isGoogleLoggingIn}>
              <Text>{isGoogleLoggingIn ? 'Signing in...' : 'Sign in with Google'}</Text>
            </Button>
          </View>

          <View>
            <Text className="text-center mt-5 underline text-primary" testID="/register">
              Create account now
            </Text>
          </View>
        </View>

      </View>
    </View>
  )
}
