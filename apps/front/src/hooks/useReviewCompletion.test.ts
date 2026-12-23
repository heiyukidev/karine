// @vitest-environment jsdom

import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { REVIEW_KIND } from '@karine/types/catch-up'

const completeReview = vi.hoisted(() => vi.fn(async () => null))
const completeReviewOnUnload = vi.hoisted(() => vi.fn(async () => undefined))

vi.mock('@clerk/vue', () => ({ useAuth: () => ({ getToken: ref(async () => 'token') }) }))
vi.mock('@/lib/toast', () => ({ notify: vi.fn() }))
vi.mock('@/hooks/review.hooks', () => ({
  useCompleteReview: () => completeReview,
  useReviewSeason: () => ({ data: ref({ reviewTimes: {}, completions: [] }) }),
}))
// Close out is in season, so leaving the Review page records a dismissal.
vi.mock('@karine/task-logic/review-season', () => ({ shouldRecordLeaveDismissal: () => true }))
vi.mock('@/logic/reviewUnload', () => ({ completeReviewOnUnload }))

import { useReviewCompletion } from './useReviewCompletion'

const mountCompletion = () =>
  mount(
    defineComponent({
      setup() {
        useReviewCompletion(REVIEW_KIND.closeOut)
        return () => h('div')
      },
    }),
  )

describe('useReviewCompletion', () => {
  beforeEach(() => {
    completeReview.mockClear()
    completeReviewOnUnload.mockClear()
  })

  it('records a dismissal when the User leaves a Review in season', () => {
    mountCompletion().unmount()

    expect(completeReview).toHaveBeenCalledWith(REVIEW_KIND.closeOut, 'dismissed')
  })
})
