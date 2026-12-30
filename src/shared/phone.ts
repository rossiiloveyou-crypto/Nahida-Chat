import { IPC } from './ipc'

/** Phone wire contract. Desktop owns pairing and service control. */
export interface PhoneSettings { enabled: boolean; port: number }
export function normalizePhoneSettings(input?: Partial<PhoneSettings>): PhoneSettings {
  return { enabled: input?.enabled === true, port: Number.isInteger(input?.port) && input!.port! >= 1 && input!.port! <= 65526 ? input!.port! : 7843 }
}
export interface PhoneDevice { id: string; name: string; createdAt: number; lastSeenAt: number }
export interface PhoneStatus {
  enabled: boolean
  port: number
  /** LAN-reachable IPv4 addresses (no loopback, link-local 169.254.x, or virtual/tunnel adapters); an empty list is valid. */
  urls: string[]
  /** Desktop self-test address, separate from LAN URLs; null while disabled. */
  localUrl: string | null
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
export interface PhoneTicket { ticket: string; expiresAt: number }
export const PHONE_CHAT_CHANNELS: readonly string[] = [
  IPC.chatDelta, IPC.chatReasoning, IPC.chatTool, IPC.chatApproval, IPC.chatDone, IPC.chatError
]
export const PHONE_PUSH_CHANNELS: readonly string[] = [
  ...PHONE_CHAT_CHANNELS, IPC.memoryModelProgress, IPC.storyEmbeddingProgress, IPC.qqEvent
]
export interface PhoneStreamEvent { channel: string; payload: unknown }
