export enum GoogleEventActionType {
  needsAction = 'needsAction',
  accepted = 'accepted',
  declined = 'declined',
}
export enum EventStatus {
  'cancelled' = 'cancelled',
}
export interface GoogleAttendee {
  email: string
  responseStatus: GoogleEventActionType
}
export interface Calendar {
  id: string
  summary: string
  attendees: GoogleAttendee[]
  organizer: {
    email: string
  }
  start: {
    dateTime: string
  }
  end: {
    dateTime: string
  }
  status: EventStatus
  recurrence?: string[]
  startUnix?: number
  endUnix?: number
}
