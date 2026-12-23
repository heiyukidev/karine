import { normalizeContactEmail } from './contactTokens'

export const userEmailFields = (email: string): { email: string; emailNormalized: string } => ({
  email,
  emailNormalized: normalizeContactEmail(email),
})
