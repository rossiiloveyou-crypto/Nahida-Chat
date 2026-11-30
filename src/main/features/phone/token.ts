import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { PhoneDevice, PhonePairResult, PhoneTicket } from '@shared/phone'
import type { ExportRequest } from '@shared/transfer'

type TicketPurpose = 'events' | 'export'

interface DeviceRecord extends PhoneDevice { tokenHash: string; deviceKey?: string; revoked?: boolean }
const hash = (value: string): Buffer => createHash('sha256').update(value).digest()
const safeEqual = (left: string, right: string): boolean => timingSafeEqual(hash(left), hash(right))

/** Credential tokens are returned only on pairing and stored as hashes on the host.
 * deviceKey is a stable browser identity, never an authentication credential; a revoked
 * identity remains as a tombstone so a later code-verified pair can reuse its row. */
export class PhoneTokenStore {
  private devices: DeviceRecord[]
  private tickets = new Map<string, { deviceId: string; expiresAt: number; purpose: TicketPurpose; exportRequest?: ExportRequest }>()
  private invalidations = new Set<(deviceId?: string) => void>()
  private code: string | null = null
  private expiresAt = 0
  private failures = 0
  constructor(private readonly file: string, private readonly now: () => number = Date.now) {
    this.devices = []
    if (existsSync(file)) {
      const records: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!Array.isArray(records) || records.some(item => !item ||
          typeof item.id !== 'string' || typeof item.name !== 'string' ||
          !/^[a-f0-9]{64}$/.test(item.tokenHash) || !Number.isFinite(item.createdAt) || !Number.isFinite(item.lastSeenAt))) {
        throw new Error('Invalid phone device store')
      }
      this.devices = records.map(({ id, name, tokenHash, createdAt, lastSeenAt, deviceKey, revoked }) => ({ id, name, tokenHash, createdAt, lastSeenAt, ...(typeof deviceKey === 'string' ? { deviceKey } : {}), ...(revoked === true ? { revoked } : {}) }))
    }
  }
  private persist(next: DeviceRecord[]): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const temp = this.file + '.tmp'
    writeFileSync(temp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 })
    renameSync(temp, this.file)
    this.devices = next
  }
  rotateCode(): void {
    const previous = this.code
    do { this.code = String(randomInt(0, 1_000_000)).padStart(6, '0') } while (this.code === previous)
    this.expiresAt = this.now() + 5 * 60_000
    this.failures = 0
  }
  pairing(): { pairingCode: string; expiresAt: number } {
    if (!this.code || this.now() >= this.expiresAt) this.rotateCode()
    return { pairingCode: this.code!, expiresAt: this.expiresAt }
  }
  clearCode(): void { this.code = null; this.expiresAt = 0; this.failures = 0 }
  list(): PhoneDevice[] {
    return this.devices.filter(device => !device.revoked).map(({ id, name, createdAt, lastSeenAt }) => ({ id, name, createdAt, lastSeenAt }))
  }
  pair(code: string, name = 'Phone', deviceKey?: string): PhonePairResult | null {
    if (!this.code || this.now() >= this.expiresAt) { this.rotateCode(); return null }
    if (!safeEqual(code, this.code)) {
      if (++this.failures >= 5) this.rotateCode()
      return null
    }
    const previous = deviceKey ? this.devices.find(device => device.deviceKey === deviceKey) : undefined
    if (!previous && this.devices.length >= 100) throw new Error('Phone device limit reached')
    const token = randomBytes(32).toString('hex'), now = this.now()
    const record: DeviceRecord = { id: previous?.id ?? randomUUID(), name: name.trim().slice(0, 80) || 'Phone', tokenHash: hash(token).toString('hex'), createdAt: previous?.createdAt ?? now, lastSeenAt: now, ...(deviceKey ? { deviceKey } : {}) }
    this.persist([...this.devices.filter(device => device.id !== record.id), record])
    if (previous) {
      for (const [key, entry] of this.tickets) if (entry.deviceId === previous.id) this.tickets.delete(key)
      for (const listener of this.invalidations) listener(previous.id)
    }
    this.rotateCode()
    const { tokenHash: _, deviceKey: _key, revoked: _revoked, ...device } = record
    return { token, device }
  }
  authenticate(token: string): PhoneDevice | null {
    if (!/^[a-f0-9]{64}$/.test(token)) return null
    const digest = hash(token)
    let match: DeviceRecord | undefined
    for (const device of this.devices) {
      if (timingSafeEqual(digest, Buffer.from(device.tokenHash, 'hex')) && !device.revoked) match = device
    }
    if (!match) return null
    const now = this.now()
    if (now - match.lastSeenAt >= 60_000) {
      const id = match.id
      this.persist(this.devices.map(device => device.id === id ? { ...device, lastSeenAt: now } : device))
      match = this.devices.find(device => device.id === id)!
    }
    const { tokenHash: _, deviceKey: _key, revoked: _revoked, ...device } = match
    return device
  }
  issueTicket(deviceId: string, purpose: TicketPurpose = 'events', exportRequest?: ExportRequest): PhoneTicket {
    this.pruneTickets()
    if (!this.hasDevice(deviceId)) throw new Error('Unknown phone device')
    const owned = [...this.tickets].filter(([, value]) => value.deviceId === deviceId && value.purpose === purpose)
    while (owned.length >= 4) this.tickets.delete(owned.shift()![0])
    const ticket = randomBytes(32).toString('hex'), expiresAt = this.now() + 60_000
    this.tickets.set(hash(ticket).toString('hex'), { deviceId, expiresAt, purpose, ...(exportRequest ? { exportRequest: { ...exportRequest } } : {}) })
    return { ticket, expiresAt }
  }
  consumeTicket(ticket: string, purpose: TicketPurpose = 'events', deviceId?: string): (PhoneDevice & { exportRequest?: ExportRequest }) | null {
    this.pruneTickets()
    if (!/^[a-f0-9]{64}$/.test(ticket)) return null
    const key = hash(ticket).toString('hex'), entry = this.tickets.get(key)
    if (!entry || entry.purpose !== purpose || (deviceId !== undefined && entry.deviceId !== deviceId)) return null
    this.tickets.delete(key)
    const device = this.list().find(device => device.id === entry.deviceId)
    return device ? { ...device, ...(entry.exportRequest ? { exportRequest: entry.exportRequest } : {}) } : null
  }
  private pruneTickets(): void {
    for (const [key, entry] of this.tickets) if (entry.expiresAt <= this.now()) this.tickets.delete(key)
  }
  hasDevice(id: string): boolean { return this.devices.some(device => device.id === id && !device.revoked) }
  onInvalidate(listener: (deviceId?: string) => void): () => void {
    this.invalidations.add(listener)
    return () => { this.invalidations.delete(listener) }
  }
  clearTickets(): void { this.tickets.clear() }
  revoke(id: string): void {
    this.persist(this.devices.flatMap(device => device.id !== id ? [device] : device.deviceKey ? [{ ...device, revoked: true }] : []))
    for (const [key, entry] of this.tickets) if (entry.deviceId === id) this.tickets.delete(key)
    for (const listener of this.invalidations) listener(id)
  }
  rotateTokens(): void {
    this.persist([]); this.clearTickets(); this.rotateCode()
    for (const listener of this.invalidations) listener()
  }
}
