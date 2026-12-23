import { describe, expect, it } from 'vitest'
import { buildAndroidAssetLinks, buildAppleAppSiteAssociation } from '../../server/appLinkAssociation.mjs'

describe('buildAppleAppSiteAssociation', () => {
  it('returns null without a team id', () => {
    expect(buildAppleAppSiteAssociation('')).toBeNull()
    expect(buildAppleAppSiteAssociation('   ')).toBeNull()
  })

  it('claims /org/* for org.example.karine', () => {
    expect(buildAppleAppSiteAssociation('AB12CD34EF')).toEqual({
      applinks: {
        apps: [],
        details: [
          {
            appID: 'AB12CD34EF.org.example.karine',
            paths: ['/org/*'],
          },
        ],
      },
    })
  })
})

describe('buildAndroidAssetLinks', () => {
  it('returns empty list without fingerprints', () => {
    expect(buildAndroidAssetLinks([])).toEqual([])
    expect(buildAndroidAssetLinks(['', '  '])).toEqual([])
  })

  it('emits one statement for package fingerprints', () => {
    expect(buildAndroidAssetLinks(['AA:BB', 'CC:DD'])).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'org.example.karine',
          sha256_cert_fingerprints: ['AA:BB', 'CC:DD'],
        },
      },
    ])
  })
})
