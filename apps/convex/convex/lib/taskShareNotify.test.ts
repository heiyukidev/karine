import { describe, expect, it } from 'vitest'
import { buildShareUpdateSummaryLines, totalShareNotifyEventCount } from './taskShareNotify'

const emptyCounts = {
  fieldEditCount: 0,
  attachmentAddCount: 0,
  attachmentRemoveCount: 0,
  myDoneCount: 0,
  myDoneClearCount: 0,
  placeCount: 0,
}

describe('buildShareUpdateSummaryLines', () => {
  it('renders known count literals and skips zero buckets', () => {
    expect(
      buildShareUpdateSummaryLines({
        fieldEditCount: 2,
        attachmentAddCount: 1,
        attachmentRemoveCount: 0,
        myDoneCount: 1,
        myDoneClearCount: 0,
        placeCount: 0,
      }),
    ).toEqual(['2 field updates', '1 attachment added', '1 delegate marked done'])
  })

  it('uses singular copy for a single field update and attachment remove', () => {
    expect(
      buildShareUpdateSummaryLines({
        ...emptyCounts,
        fieldEditCount: 1,
        attachmentRemoveCount: 1,
        myDoneClearCount: 1,
        placeCount: 1,
      }),
    ).toEqual(['1 field update', '1 attachment removed', '1 delegate cleared done', '1 placement update'])
  })

  it('omits Task titles from the payload', () => {
    const lines = buildShareUpdateSummaryLines({
      fieldEditCount: 3,
      attachmentAddCount: 2,
      attachmentRemoveCount: 0,
      myDoneCount: 0,
      myDoneClearCount: 0,
      placeCount: 4,
    })
    expect(lines).toEqual(['3 field updates', '2 attachments added', '4 placement updates'])
    expect(lines.join(' ')).not.toMatch(/Buy milk|description|@/i)
  })

  it('returns no lines when every count is zero', () => {
    expect(buildShareUpdateSummaryLines(emptyCounts)).toEqual([])
  })
})

describe('totalShareNotifyEventCount', () => {
  it('sums known count literals', () => {
    expect(
      totalShareNotifyEventCount({
        fieldEditCount: 2,
        attachmentAddCount: 1,
        attachmentRemoveCount: 3,
        myDoneCount: 1,
        myDoneClearCount: 4,
        placeCount: 5,
      }),
    ).toBe(16)
  })

  it('is zero when every bucket is zero', () => {
    expect(totalShareNotifyEventCount(emptyCounts)).toBe(0)
  })
})
