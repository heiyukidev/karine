import { describe, expect, it } from 'vitest'
import {
  CUTOVER_CLUSTER_END_MS,
  CUTOVER_CLUSTER_START_MS,
  isInCutoverCluster,
  shouldRestampCutoverTracking,
} from './trackingIntervalsCutover'

describe('trackingIntervalsCutover helpers', () => {
  it('matches the widened cutover cluster window', () => {
    expect(isInCutoverCluster(CUTOVER_CLUSTER_START_MS)).toBe(true)
    expect(isInCutoverCluster(CUTOVER_CLUSTER_END_MS - 1)).toBe(true)
    expect(isInCutoverCluster(CUTOVER_CLUSTER_START_MS - 1)).toBe(false)
    expect(isInCutoverCluster(CUTOVER_CLUSTER_END_MS)).toBe(false)
  })

  it('re-stamps only when trackingStartAt is in the cluster and after the root anchor', () => {
    const rootAnchor = Date.UTC(2026, 6, 1, 8, 0, 0, 0)
    const cutoverStamp = Date.UTC(2026, 6, 27, 6, 0, 0, 0)
    const sameDayRestore = Date.UTC(2026, 6, 27, 18, 0, 0, 0)

    expect(shouldRestampCutoverTracking(cutoverStamp, rootAnchor)).toBe(true)
    expect(shouldRestampCutoverTracking(sameDayRestore, sameDayRestore)).toBe(false)
    expect(shouldRestampCutoverTracking(rootAnchor, rootAnchor)).toBe(false)
  })
})
