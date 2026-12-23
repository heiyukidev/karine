import { mapAppLinkPath } from '@/logic/appLinkPath'
import { markResumeIntent } from '@/logic/orgEntry'

/** Rewrite Universal / App Links from app.karine.invalid onto mobile routes. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const mapped = mapAppLinkPath(path)
  if (mapped == null) {
    return path
  }
  markResumeIntent()
  return mapped
}
