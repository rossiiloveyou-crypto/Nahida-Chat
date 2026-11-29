/** Phone P1 wire contract. Desktop owns pairing and service control. */
export interface PhoneSettings { enabled: boolean; port: number }
export function normalizePhoneSettings(input?: Partial<PhoneSettings>): PhoneSettings {
  return { enabled: input?.enabled === true, port: Number.isInteger(input?.port) && input!.port! >= 1 && input!.port! <= 65526 ? input!.port! : 7843 }
}
export interface PhoneDevice { id: string; name: string; createdAt: number; lastSeenAt: number }
export interface PhoneStatus {
  enabled: boolean
  port: number
  urls: string[]
  pairingCode: string | null
  expiresAt: number | null
  devices: PhoneDevice[]
}
export type PhoneControl =
  | { action: 'enable'; port?: number }
  | { action: 'disable' }
  | { action: 'rotate-token' }
  | { action: 'revoke'; id: string }
export interface PhonePairRequest { code: string; name?: string }
export interface PhonePairResult { token: string; device: PhoneDevice }
export interface PhoneInvokeRequest { channel: string; args?: unknown[] }
