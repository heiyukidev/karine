import { defineStore } from 'pinia'
import { type Team } from '@/types/Team'

export interface TeamsStoreState {
  teams: Team[]
}

export const useTeamsStore = defineStore('teams', {
  state: (): TeamsStoreState => ({
    teams: [],
  }),
  actions: {},
})
