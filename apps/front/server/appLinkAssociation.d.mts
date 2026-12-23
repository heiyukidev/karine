export interface AppleAppSiteAssociation {
  applinks: {
    apps: never[]
    details: { appID: string; paths: string[] }[]
  }
}

export interface AndroidAssetLink {
  relation: string[]
  target: {
    namespace: 'android_app'
    package_name: string
    sha256_cert_fingerprints: string[]
  }
}

export function buildAppleAppSiteAssociation(teamId: string | undefined): AppleAppSiteAssociation | null

export function buildAndroidAssetLinks(fingerprints: readonly string[]): AndroidAssetLink[]

export function parseAndroidFingerprintEnv(raw: string | undefined): string[]
