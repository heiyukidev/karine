const CreateOrg = import('@/views/onboarding/CreateOrg.vue')

export default [
  {
    path: 'create-org',
    name: 'onboarding-create-org',
    component: () => CreateOrg,
  },
]
