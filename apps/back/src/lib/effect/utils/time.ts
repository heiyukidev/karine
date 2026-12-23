import { DateTime } from 'luxon'

export const getEventTimeUnix = (time: { date?: string; dateTime?: string; timeZone?: string }): number => {
  const iso = time.date ?? time.dateTime
  if (iso == null || iso === '') {
    throw new Error('Google event time requires a non-empty date or dateTime')
  }
  const dt = DateTime.fromISO(iso)
  if (!dt.isValid) {
    throw new Error(`Google event time is not valid ISO: ${iso}${dt.invalidReason ? ` (${dt.invalidReason})` : ''}`)
  }
  return dt.toMillis()
}
