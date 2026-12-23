import React, { createElement } from 'react'
// @ts-expect-error apps/mobile has no react-dom types
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs'
import { OrgChromeTabBar } from '@/components/navigation/OrgChromeTabJumper'
import { applyResumeOrgEntry, resetOrgEntryForTest, setOrgEntryAfterInteractionsRunnerForTest } from '../orgEntry'

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return { ...actual, default: actual, useEffect: (effect: () => void) => effect() }
})

// Outside a tab screen, useNavigation returns the parent Stack, which has no jumpTo.
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: () => undefined }) }))

// Vitest compiles this project's JSX to React.createElement.
vi.stubGlobal('React', React)

describe('OrgChromeTabBar', () => {
  afterEach(() => {
    resetOrgEntryForTest()
  })

  it('lets Org entry jump tabs through the tab navigator it is given', async () => {
    setOrgEntryAfterInteractionsRunnerForTest((callback) => {
      callback()
    })
    const jumpTo = vi.fn()
    const props = { insets: { top: 0, right: 0, bottom: 34, left: 0 }, navigation: { jumpTo } }

    renderToStaticMarkup(createElement(OrgChromeTabBar, props as unknown as BottomTabBarProps))

    const result = await applyResumeOrgEntry(
      {
        orgId: 'org_1',
        teams: [{ _id: 'team_inbox', orgId: 'org_1', isDeletable: false }],
        teamsLoading: false,
        clerkIsLoaded: true,
        isProfileLoaded: true,
        backgroundMs: null,
        coldStartHandledOrgId: null,
      },
      {
        dismissCapture: vi.fn(),
        openCapture: vi.fn(),
        replaceRoute: vi.fn(),
        getLastNotificationResponseAsync: async () => null,
      },
    )

    expect(result).toBe('applied')
    expect(jumpTo).toHaveBeenCalledWith('(tasks)', undefined)
  })
})
