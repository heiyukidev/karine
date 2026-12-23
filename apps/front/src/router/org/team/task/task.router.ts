const TaskNoSection = import('@/views/org/team/task/TaskNoSection.vue')

export default [
  {
    path: '',
    name: 'tasks',
    component: () => TaskNoSection,
  },
  {
    path: ':taskId',
    name: 'edit-task',
    component: () => TaskNoSection,
  },
]
