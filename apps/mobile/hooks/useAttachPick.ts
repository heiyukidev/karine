import { assign } from 'lodash'
import { useCallback, useRef, useState } from 'react'
import {
  pick as pickAttachment,
  type AttachPickHost,
  type AttachPickLaunchLock,
  type AttachPickSource,
} from '@/logic/attachPickPresentation'

export function useAttachPick(options?: { disabled?: boolean }) {
  const [isLaunching, setIsLaunching] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const launchingRef = useRef(false)
  const disabledRef = useRef(options?.disabled)
  disabledRef.current = options?.disabled

  const setLaunching = useCallback((next: boolean) => {
    launchingRef.current = next
    setIsLaunching(next)
  }, [])

  const lockRef = useRef<AttachPickLaunchLock | null>(null)
  const lock =
    lockRef.current ??
    (lockRef.current = {
      get isLaunching() {
        return launchingRef.current
      },
      setLaunching,
      get disabled() {
        return Boolean(disabledRef.current)
      },
    })

  const reset = useCallback(() => {
    launchingRef.current = false
    setIsLaunching(false)
    setIsUploading(false)
  }, [])

  const pick = useCallback(
    async (source: AttachPickSource, host: AttachPickHost) => {
      const withLock = assign({}, host, { lock })
      if (host.commit === 'persist') {
        setIsUploading(true)
        try {
          await pickAttachment(source, withLock)
        } finally {
          setIsUploading(false)
        }
        return
      }
      await pickAttachment(source, withLock)
    },
    [lock],
  )

  return { isLaunching, isUploading, reset, pick }
}
