import { IPC } from '@shared/ipc'
import type { Settings } from '@shared/types'
import { secretChannels } from './whitelist.generated'

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'apiKeyEnc').map(([key, item]) =>
    [key, key === 'apiKey' ? '' : redact(item)]))
}

export function sanitizeResponse(channel: string, value: unknown): unknown {
  if (channel === IPC.appInfo && value && typeof value === 'object') {
    const { userDataPath: _, promptRoot: __, ...info } = value as Record<string, unknown>
    return info
  }
  // Other path fields intentionally pass through to paired controllers for editing host settings.
  return secretChannels.has(channel) ? redact(value) : value
}

/** Never pass client-owned encrypted blobs or availability metadata into the desktop store. */
function cleanInput(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cleanInput)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).filter(([key, item]) =>
    !['apiKeyEnc', 'apiKeyUnavailable', 'keyStorage', '__proto__', 'constructor', 'prototype'].includes(key) &&
    !(key === 'apiKey' && (item === '' || item === undefined))
  ).map(([key, item]) => [key, cleanInput(item)]))
}

export function protectPhoneInput(channel: string, args: unknown[], current: () => Settings): unknown[] {
  if (channel !== IPC.settingsSave && channel !== IPC.modelProfileSave) return args
  const input = args[0]
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected settings object')
  const clean = cleanInput(input) as Record<string, unknown>
  const settings = current()
  // normalizeDraft/normalizeProfiles turn a missing key into ''. Rehydrate only on this trusted boundary.
  const preserve = (draft: Record<string, unknown>): Record<string, unknown> => {
    const existing = settings.modelProfiles.find(profile => profile.id === draft.id)
    if (draft.apiKey !== undefined && typeof draft.apiKey !== 'string') throw new Error('Invalid apiKey')
    if (existing && draft.apiKey === undefined) return { ...draft, apiKey: existing.apiKey, apiKeyUnavailable: existing.apiKeyUnavailable }
    return draft
  }
  if (channel === IPC.modelProfileSave) return [preserve(clean), ...args.slice(1)]
  // Service lifetime and pairing remain desktop-only even when a phone replays all Settings.
  delete clean.phone
  if (Array.isArray(clean.modelProfiles)) {
    clean.modelProfiles = clean.modelProfiles.map(profile => {
      if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw new Error('Invalid profile')
      return preserve(profile as Record<string, unknown>)
    })
  }
  return [clean, ...args.slice(1)]
}
