import { useForm, useStore, type ReactFormExtendedApi } from '@tanstack/react-form'
import { getUserTimezone } from '@karine/datetime'
import { toCaptureCreateInput } from '@karine/task-logic/capture'
import {
  canSubmitCapture,
  resolveCaptureComposeTeamId,
  resolveCaptureFormValues,
  resolveCaptureSubmit,
  type CaptureSheetFormPort,
} from '@/logic/capture/capture-session'
import type { CaptureComposeValues, StagedTaskAttachment } from '@/logic/capture/task-form-types'
import { showToast } from '@/components/ui/toast'
import { useTags } from '@/hooks/tags'
import { getDeviceCopy } from '@/logic/deviceCopy.expo'
import { useCallback, useMemo, useRef } from 'react'
import { get } from 'lodash'

export type { CaptureComposeValues, StagedTaskAttachment }

export type CaptureFormMode = {
  defaults?: Partial<CaptureComposeValues>
  onCreateSuccess?: () => void
  userId?: string | null
  orgId?: string | null
}

export type CaptureFormReturn = {
  form: ReactFormExtendedApi<CaptureComposeValues, any, any, any, any, any, any, any, any, any, any, any>
  submit: () => Promise<void>
  canSubmit: boolean
  captureFormPort: CaptureSheetFormPort
}

export function useCaptureForm(mode: CaptureFormMode): CaptureFormReturn {
  const { tags } = useTags()
  const sessionRef = useRef({ tags, mode })
  sessionRef.current = { tags, mode }

  const createDefaults = useMemo(() => resolveCaptureFormValues(mode.defaults), [mode.defaults])

  const form = useForm({
    defaultValues: createDefaults,
    onSubmit: async ({ value }) => {
      const { tags: tagCatalog, mode: current } = sessionRef.current
      const userId = current.userId ?? ''
      const orgId = current.orgId ?? ''
      const rawTitle = get(value, 'title', '')
      const stagedAttachments = get(value, 'stagedAttachments') ?? []
      const policy = resolveCaptureSubmit(rawTitle, stagedAttachments, tagCatalog)
      const create = toCaptureCreateInput(policy, {
        teamId: resolveCaptureComposeTeamId(get(value, 'teamId'), get(current.defaults, 'teamId')),
        rawTitle,
        timezone: getUserTimezone(),
      })
      if (!create) {
        return
      }

      const result = getDeviceCopy()
        .scope({ userId, orgId })
        .write({
          type: 'createTask',
          create,
          stagedAttachments,
          baselineTeamId: get(current.defaults, 'teamId'),
        })
      if (!result.ok) {
        if (result.message) showToast(result.message)
        return
      }
      form.reset(resolveCaptureFormValues(current.defaults))
      current.onCreateSuccess?.()
    },
  })

  const submit = useCallback(async () => {
    await form.handleSubmit()
  }, [form])

  const formValues = useStore(form.store, (state: { values: CaptureComposeValues }) => state.values)
  const canSubmit = useMemo(() => canSubmitCapture(formValues, { tagCatalog: tags }), [formValues, tags])

  const captureFormPort = useMemo(
    (): CaptureSheetFormPort => ({
      readTeamId: () => get(form.state.values, 'teamId', ''),
      readValues: () => form.state.values,
      reset: (values) => {
        form.reset(values)
        form.setFieldValue('teamId', get(values, 'teamId', ''))
      },
      setTeamId: (teamId) => {
        form.setFieldValue('teamId', teamId)
      },
    }),
    [form],
  )

  return {
    form,
    submit,
    canSubmit,
    captureFormPort,
  }
}
