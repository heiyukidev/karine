import UserType from './UserType'

export default class UpdateUserInput implements Partial<UserType> {
  firstName!: string

  lastName!: string
}
