import lodash from 'lodash'

const { compact, map, trim } = lodash

const BUNDLE_ID = 'org.example.karine'
const PACKAGE_NAME = 'org.example.karine'

export const buildAppleAppSiteAssociation = (teamId) => {
  const id = trim(teamId)
  if (!id) return null
  return {
    applinks: {
      apps: [],
      details: [
        {
          appID: `${id}.${BUNDLE_ID}`,
          paths: ['/org/*'],
        },
      ],
    },
  }
}

export const buildAndroidAssetLinks = (fingerprints) => {
  const sha256 = compact(map(fingerprints, (fp) => trim(fp)))
  if (sha256.length === 0) return []
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: PACKAGE_NAME,
        sha256_cert_fingerprints: sha256,
      },
    },
  ]
}

export const parseAndroidFingerprintEnv = (raw) => {
  if (!raw) return []
  return compact(map(String(raw).split(','), (part) => trim(part)))
}
