/** Phone-generated Create id. Uses expo-crypto — Hermes has no Web Crypto global. */
export function newPhoneCreateId(): string {
  return require('expo-crypto').randomUUID()
}
