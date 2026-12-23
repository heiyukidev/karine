export default [
  {
    path: '',
    redirect: (to: { params: { teamId?: string } }) => ({
      name: 'settings-account',
      params: { teamId: to.params.teamId },
    }),
  },
  {
    path: ':pathMatch(.*)*',
    redirect: (to: { params: { teamId?: string } }) => ({
      name: 'settings-account',
      params: { teamId: to.params.teamId },
    }),
  },
]
