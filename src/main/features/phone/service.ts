import { app } from 'electron'
import { networkInterfaces } from 'node:os'
import { isIPv4 } from 'node:net'
import { join } from 'node:path'
import type { PhoneControl, PhoneSettings, PhoneStatus } from '@shared/phone'
import { normalizePhoneSettings } from '@shared/phone'
import { settingsStore } from '../settings/settingsStore'
import { PhoneTokenStore } from './token'
import { PhoneServer } from './server'

/** All lifecycle mutations run on one queue, including requests from different desktop windows. */
export class PhoneService {
  private server: PhoneServer | null = null
  private tokens: PhoneTokenStore | null = null
  private tail: Promise<unknown> = Promise.resolve()
  constructor(private readonly options: {
    userData: () => string
    rendererRoot: () => string
    settings: typeof settingsStore
  }) {}
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work)
    this.tail = result.catch(() => {})
    return result
  }
  private async enable(port?: number): Promise<void> {
    if (this.server) return
    const config = normalizePhoneSettings({ ...this.options.settings.get().phone, ...(port === undefined ? {} : { port }) })
    const tokens = this.tokens ?? new PhoneTokenStore(join(this.options.userData(), 'phone/devices.json'))
    const server = new PhoneServer({ rendererRoot: this.options.rendererRoot(), tokens, settings: () => this.options.settings.get() })
    await server.start(config.port)
    try { this.options.settings.save({ phone: { enabled: true, port: config.port } }) }
    catch (error) { await server.stop(); throw error }
    this.tokens = tokens; this.server = server
  }
  start(): Promise<PhoneStatus> {
    return this.serial(async () => {
      if (normalizePhoneSettings(this.options.settings.get().phone).enabled) await this.enable()
      return this.status()
    })
  }
  status(): PhoneStatus {
    const enabled = !!this.server?.port, port = this.server?.port ?? 0
    const hosts = new Set<string>()
    for (const list of Object.values(networkInterfaces())) for (const address of list ?? []) {
      if (address.family === 'IPv4' && !address.internal && isIPv4(address.address) && !address.address.startsWith('127.')) hosts.add(address.address)
    }
    return { enabled, port, urls: enabled ? [...hosts].map(host => 'http://' + host + ':' + port + '/') : [],
      localUrl: enabled ? 'http://127.0.0.1:' + port + '/' : null,
      ...(enabled ? this.tokens!.pairing() : { pairingCode: null, expiresAt: null }),
      devices: enabled ? this.tokens!.list() : [] }
  }
  control(command: PhoneControl): Promise<PhoneStatus> {
    return this.serial(async () => {
      if (!command || typeof command !== 'object') throw new Error('Invalid phone control')
      switch (command.action) {
        case 'enable':
          if (command.port !== undefined && (!Number.isInteger(command.port) || command.port < 1 || command.port > 65526)) throw new Error('Invalid phone port')
          await this.enable(command.port); break
        case 'disable': {
          const config: PhoneSettings = { ...normalizePhoneSettings(this.options.settings.get().phone), enabled: false }
          this.options.settings.save({ phone: config })
          await this.server?.stop(); this.server = null; break
        }
        case 'rotate-token':
          if (!this.server) throw new Error('Phone service disabled')
          this.tokens!.rotateTokens(); break
        case 'revoke':
          if (!this.server) throw new Error('Phone service disabled')
          if (typeof command.id !== 'string') throw new Error('Invalid phone device')
          this.tokens!.revoke(command.id); break
        default: throw new Error('Invalid phone action')
      }
      return this.status()
    })
  }
  /** App shutdown does not change the user's persisted enable preference. */
  stop(): Promise<void> { return this.serial(async () => { await this.server?.stop(); this.server = null }) }
}

export const phoneService = new PhoneService({ userData: () => app.getPath('userData'),
  rendererRoot: () => join(__dirname, '../renderer'), settings: settingsStore })
let hooked = false
export function startPhoneService(): void {
  if (!hooked) {
    hooked = true
    app.on('before-quit', () => { void phoneService.stop().catch(() => console.error('[phone] shutdown failed')) })
  }
  void phoneService.start().catch(() => console.error('[phone] startup failed; service not listening'))
}
