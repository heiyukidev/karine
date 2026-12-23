import { Data } from 'effect'

export class GoogleApiError extends Data.TaggedError('GoogleApiError')<{
  status: number
  message: string
  calendarId?: string
}> {}

export class GoogleAuthError extends Data.TaggedError('GoogleAuthError')<{
  message: string
  refreshToken?: string
}> {}

export class GoogleRateLimitError extends Data.TaggedError('GoogleRateLimitError')<{
  retryAfter?: number
  calendarId?: string
}> {}

export class GoogleNotFoundError extends Data.TaggedError('GoogleNotFoundError')<{
  resourceId: string
  calendarId?: string
}> {}

export class GoogleGoneError extends Data.TaggedError('GoogleGoneError')<{
  calendarId: string
  syncToken?: string
}> {}

export class ConvexLookupError extends Data.TaggedError('ConvexLookupError')<{
  operation: string
  entityId?: string
  message?: string
}> {}

export class QStashPublishError extends Data.TaggedError('QStashPublishError')<{
  queue: string
  message: string
}> {}

export class WebhookError extends Data.TaggedError('WebhookError')<{
  reason: string
  calendarId?: string
}> {}

export class ValidationError extends Data.TaggedError('ValidationError')<{
  message: string
  field?: string
}> {}

export class ClerkApiError extends Data.TaggedError('ClerkApiError')<{
  message: string
  clerkId?: string
}> {}

export type AppError =
  | GoogleApiError
  | GoogleAuthError
  | GoogleRateLimitError
  | GoogleNotFoundError
  | GoogleGoneError
  | ConvexLookupError
  | QStashPublishError
  | WebhookError
  | ValidationError
  | ClerkApiError
