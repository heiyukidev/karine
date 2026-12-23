import type { Org } from '@/types/Org'
import type { TaskView } from '@/types/Task'
import type { Team } from '@/types/Team'
import type { Tag } from '@/types/Tag'
import { Priority, TagStatus, TaskStatus } from '@karine/types'

export const getEmptyOrg = (): Org => ({
  id: '',
  name: '',
})

export const getEmptyTeam = (): Team => ({
  _id: '',
  isDeletable: false,
  name: '',
  orgId: '',
  isActive: true,
  org: getEmptyOrg(),
})

export const getEmptyTask = (): TaskView => ({
  id: '',
  _id: '',
  status: TaskStatus.active,
  ownerId: '',
  tagIds: [],
  title: '',
  priority: Priority.Neutral,
  childTasks: [],
  dueTime: 0,
  endTime: 0,
  completedAt: undefined,
  teamId: '',
  recurrence: {
    rrule: '',
    timezone: '',
    isActive: false,
    frequency: '',
  },
})

export const getEmptyTag = (): Tag => ({
  id: '',
  _id: '',
  title: '',
  status: TagStatus.active,
  color: '',
  ownerId: '',
  teamId: '',
})
