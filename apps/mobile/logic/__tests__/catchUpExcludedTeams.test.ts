import { describe, expect, it, vi } from 'vitest'

vi.mock('@gorhom/bottom-sheet', () => ({
  BottomSheetBackdrop: () => null,
  BottomSheetModal: () => null,
  BottomSheetScrollView: () => null,
}))
vi.mock('react-native', () => ({
  Text: () => null,
  View: () => null,
  Switch: () => null,
  StyleSheet: { create: (styles: unknown) => styles },
  useColorScheme: () => 'dark',
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }),
}))
vi.mock('@/hooks/catchUp', () => ({
  useUpdateCatchUpExcludedTeams: () => async () => undefined,
}))

import { nextCatchUpExcludedTeamIds } from '@/components/catch-up/CatchUpSettings'

const ORG_LISTS = ['list_inbox', 'list_house']

describe('nextCatchUpExcludedTeamIds', () => {
  it('adds the List to this org’s excluded set when Catch Up turns it off', () => {
    expect(
      nextCatchUpExcludedTeamIds({
        orgTeamIds: ORG_LISTS,
        excludedTeamIds: ['list_other_org', 'list_inbox'],
        teamId: 'list_house',
        included: false,
      }),
    ).toEqual(['list_inbox', 'list_house'])
  })

  it('removes the List from this org’s excluded set when Catch Up turns it on', () => {
    expect(
      nextCatchUpExcludedTeamIds({
        orgTeamIds: ORG_LISTS,
        excludedTeamIds: ['list_other_org', 'list_inbox', 'list_house'],
        teamId: 'list_house',
        included: true,
      }),
    ).toEqual(['list_inbox'])
  })

  it('writes only this org’s remaining exclusions when the List is already included', () => {
    expect(
      nextCatchUpExcludedTeamIds({
        orgTeamIds: ORG_LISTS,
        excludedTeamIds: ['list_other_org', 'list_inbox'],
        teamId: 'list_house',
        included: true,
      }),
    ).toEqual(['list_inbox'])
  })
})
