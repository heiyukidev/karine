// Run after building the workspace packages. No accounts or network required.
const { getNextOccurrenceDueTime } = require('../packages/recurrence/dist/cjs/index.js')

const hour = (value) => Date.UTC(2026, 0, 10, value)
const next = getNextOccurrenceDueTime({
  templateDueTime: hour(9),
  recurrence: { rrule: 'FREQ=HOURLY', timezone: 'UTC', isActive: true },
  afterTime: hour(12),
  completedDueTimes: new Set(),
  exceptionOccurrences: [hour(13)],
})

console.log('Hourly reminder starting at 09:00 UTC. Skip the 13:00 occurrence.')
console.log('Next reminder after noon:', new Date(next).toISOString())
