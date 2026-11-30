import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Settings } from '@shared/types'
import { MAX_TRANSFER_BYTES, type ExportRequest } from '@shared/transfer'
import { buildExportArtifacts, validateExportRequest } from '../transfer/service'
import { buildExportZip } from './zip'
import { allowed, pending, special, denied } from './whitelist.generated'
import { dispatch, phoneEventStub, registry } from './registry'
import { PhoneTokenStore } from './token'
import { phoneSse } from './sse'
import { createFanoutSender } from './fanout'
import { protectPhoneInput, sanitizeResponse } from './sanitize'

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json; charset=utf-8' }
const inside = (root: string, file: string): boolean => { const rel = relative(root, file); return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel)) }
class HttpError extends Error { constructor(readonly status: number, readonly code: string) { super(code) } }
function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' })
  response.end(JSON.stringify(value === undefined ? null : value))
}
async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) throw new HttpError(415, 'expected_json')
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > 1024 * 1024) throw new HttpError(413, 'body_too_large')
    chunks.push(Buffer.from(chunk))
  }
  let value: unknown
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new HttpError(400, 'invalid_json') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'invalid_request')
  return value as Record<string, unknown>
}

/** Authenticated request/response and one-use SSE admission share device lifecycle. */
export class PhoneServer {
  private server: Server | null = null
  private root = ''
  private accepting = false
  private buckets = new Map<string, { until: number; count: number }>()
  private activeInvokes = 0
  private exporting = false
  private removeInvalidation: (() => void) | undefined
  port = 0
  constructor(private readonly options: { rendererRoot: string; tokens: PhoneTokenStore; settings: () => Settings }) {}
  private rate(key: string, max: number): boolean {
    const now = Date.now()
    for (const [id, bucket] of this.buckets) if (bucket.until <= now) this.buckets.delete(id)
    let bucket = this.buckets.get(key)
    if (!bucket) {
      if (this.buckets.size >= 2048) return false
      bucket = { until: now + 60_000, count: 0 }; this.buckets.set(key, bucket)
    }
    return ++bucket.count <= max
  }
  async start(port: number): Promise<number> {
    if (this.server) return this.port
    if (!Number.isInteger(port) || port < 1 || port > 65526) throw new Error('Invalid phone port')
    if (!registry.size) throw new Error('Phone registry is empty')
    for (const channel of allowed.keys()) if (!registry.has(channel)) throw new Error('Phone registry missing: ' + channel)
    this.root = await realpath(this.options.rendererRoot)
    const inspect = async (dir: string): Promise<void> => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const file = join(dir, entry.name)
        if (entry.isSymbolicLink()) {
          if (!inside(this.root, await realpath(file))) throw new Error('Phone static symlink escape')
          // Reject all symlink directories as well, avoiding cycles and ambiguous ownership.
          throw new Error('Phone static symlink requires review')
        }
        if (entry.isDirectory()) await inspect(file)
      }
    }
    await inspect(this.root)
    for (let candidate = port; candidate < port + 10; candidate++) {
      const server = createServer((request, response) => {
        void this.handle(request, response).catch(error => {
          if (!response.headersSent && !response.destroyed) json(response, error instanceof HttpError ? error.status : 500, { error: error instanceof HttpError ? error.code : 'request_failed' })
          else response.destroy()
        })
      })
      server.requestTimeout = 15_000; server.headersTimeout = 10_000; server.keepAliveTimeout = 5_000
      server.on('connection', socket => socket.setTimeout(30_000, () => socket.destroy()))
      try {
        await new Promise<void>((done, fail) => {
          const failed = (error: Error): void => { server.off('listening', listening); fail(error) }
          const listening = (): void => { server.off('error', failed); done() }
          server.once('error', failed); server.once('listening', listening); server.listen(candidate, '0.0.0.0')
        })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') continue
        throw error
      }
      server.on('error', () => { this.accepting = false })
      this.server = server; this.port = candidate; this.accepting = true
      this.removeInvalidation = this.options.tokens.onInvalidate(id => phoneSse.disconnect(id))
      this.options.tokens.pairing()
      return candidate
    }
    throw new Error('Phone ports exhausted')
  }
  async stop(): Promise<void> {
    this.accepting = false
    phoneSse.disconnect(); this.options.tokens.clearTickets()
    this.removeInvalidation?.(); this.removeInvalidation = undefined
    const server = this.server
    if (!server) return
    await new Promise<void>((done, fail) => {
      server.close(error => error ? fail(error) : done())
      server.closeAllConnections()
    })
    this.server = null; this.port = 0; this.buckets.clear(); this.options.tokens.clearCode()
  }
  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!this.accepting) throw new HttpError(503, 'disabled')
    const rawPath = (request.url ?? '/').split('?')[0]
    const pair = rawPath === '/api/pair'
    const events = rawPath === '/api/events'
    const download = rawPath === '/api/export'
    const bearer = request.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
    const cookies = new Map((request.headers.cookie ?? '').split(';').map(value => { const index = value.indexOf('='); return [value.slice(0, index).trim(), value.slice(index + 1).trim()] }))
    const credential = bearer ?? cookies.get('nc_phone')
    const device = pair ? null : credential ? this.options.tokens.authenticate(credential) : null
    const origin = request.headers.origin
    const site = request.headers['sec-fetch-site']
    if (request.method === 'POST' && rawPath.startsWith('/api/') &&
        (!origin || (origin !== 'http://' + request.headers.host && origin !== 'https://' + request.headers.host) ||
         (site !== undefined && site !== 'same-origin' && site !== 'none'))) throw new HttpError(403, 'origin_forbidden')
    if (rawPath.startsWith('/api/') && !pair && !events && !download && !device) { json(response, 401, { error: 'unauthorized' }); return }
    if (origin && origin !== 'http://' + request.headers.host && origin !== 'https://' + request.headers.host) throw new HttpError(403, 'origin_forbidden')
    if (request.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'origin_forbidden')
    if (events) {
      if (request.method !== 'GET') throw new HttpError(405, 'method_not_allowed')
      const query = new URL(request.url!, 'http://localhost').searchParams
      const admitted = query.has('ticket')
        ? query.getAll('ticket').length === 1 ? this.options.tokens.consumeTicket(query.get('ticket')!, 'events') : null
        : device
      if (!admitted) throw new HttpError(401, 'unauthorized')
      if (!this.rate('events:' + admitted.id, 120)) throw new HttpError(429, 'rate_limited')
      phoneSse.open(admitted.id, response); return
    }
    if (download) {
      if (request.method !== 'GET') throw new HttpError(405, 'method_not_allowed')
      const query = new URL(request.url!, 'http://localhost').searchParams
      const admitted = query.getAll('ticket').length === 1
        ? this.options.tokens.consumeTicket(query.get('ticket')!, 'export', device?.id) : null
      if (!admitted?.exportRequest || (bearer && !device)) throw new HttpError(401, 'unauthorized')
      if (!this.rate('export:' + admitted.id, 30)) throw new HttpError(429, 'rate_limited')
      if (this.exporting) throw new HttpError(429, 'busy')
      this.exporting = true
      try {
        let artifacts: ReturnType<typeof buildExportArtifacts>
        try { artifacts = buildExportArtifacts(admitted.exportRequest, MAX_TRANSFER_BYTES) }
        catch {
          // Only fixed errors cross this boundary: serializer exceptions may contain data.
          json(response, 400, { error: 'export_failed', reason: '导出内容无效、为空或超过 64 MiB 上限，请缩小范围后重试' }); return
        }
        if (!this.accepting || !this.options.tokens.hasDevice(admitted.id)) throw new HttpError(401, 'unauthorized')
        const zip = admitted.exportRequest.scope === 'all' && admitted.exportRequest.format === 'st'
        const bytes = zip ? buildExportZip(artifacts.files) : Buffer.from(artifacts.files[0].text, 'utf8')
        const name = zip ? 'Nahida Chat 对话备份.zip' : artifacts.files[0].name
        const type = zip ? 'application/zip' : admitted.exportRequest.format === 'nc' ? 'application/json' : 'application/x-ndjson'
        response.writeHead(200, {
          'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(name).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase()),
          'Content-Type': type, 'Content-Length': bytes.length, 'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'
        })
        // Keep the single-export lease until the socket finishes, bounding slow downloads.
        await new Promise<void>(resolve => {
          response.once('finish', resolve); response.once('close', resolve); response.end(bytes)
        })
      } finally { this.exporting = false }
      return
    }
    if (!this.rate(pair ? 'pair:global' : device ? 'invoke:' + device.id : 'static:' + request.socket.remoteAddress, pair ? 30 : 240)) throw new HttpError(429, 'rate_limited')
    if (pair) {
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      const input = await body(request)
      if (typeof input.code !== 'string' || !/^\d{6}$/.test(input.code) || (input.name !== undefined && typeof input.name !== 'string')) throw new HttpError(400, 'invalid_pair_request')
      const incomingKey = cookies.get('nc_phone_device')
      const deviceKey = incomingKey && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(incomingKey) ? incomingKey : randomUUID()
      const result = this.options.tokens.pair(input.code, input.name as string | undefined, deviceKey)
      if (result) response.setHeader('Set-Cookie', [
        `nc_phone=${result.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`,
        `nc_phone_device=${deviceKey}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`
      ])
      json(response, result ? 200 : 401, result ?? { error: 'unauthorized' }); return
    }
    if (rawPath === '/api/session') {
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      response.setHeader('Set-Cookie', `nc_phone=${credential}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`)
      json(response, 200, { ok: true }); return
    }
    if (rawPath === '/api/export/ticket') {
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      const input = await body(request)
      let exportRequest: ExportRequest
      try { exportRequest = validateExportRequest(input as ExportRequest) }
      catch { json(response, 400, { error: 'invalid_export', reason: '导出范围、格式或会话标识无效' }); return }
      if (!this.options.tokens.authenticate(credential!)) throw new HttpError(401, 'unauthorized')
      json(response, 200, this.options.tokens.issueTicket(device!.id, 'export', exportRequest)); return
    }
    if (rawPath === '/api/ticket') {
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      json(response, 200, this.options.tokens.issueTicket(device!.id)); return
    }
    if (rawPath === '/api/invoke') {
      if (request.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      const input = await body(request), channel = input.channel, args = input.args ?? []
      if (typeof channel !== 'string' || !Array.isArray(args) || args.length > 64) throw new HttpError(400, 'invalid_invoke')
      if (!allowed.has(channel)) {
        json(response, 403, { error: 'unsupported', reason: pending.get(channel) ?? special.get(channel) ?? denied.get(channel) ?? 'not-in-matrix: desktop-only or unknown channel' }); return
      }
      if (!this.options.tokens.authenticate(credential!)) throw new HttpError(401, 'unauthorized')
      if (this.activeInvokes >= 16) throw new HttpError(429, 'busy')
      this.activeInvokes++
      try {
        const result = await dispatch(channel, protectPhoneInput(channel, args, this.options.settings), phoneEventStub(createFanoutSender(() => this.accepting && this.options.tokens.hasDevice(device!.id))))
        if (!this.accepting || !this.options.tokens.authenticate(credential!)) throw new HttpError(401, 'unauthorized')
        json(response, 200, sanitizeResponse(channel, result))
      } catch (error) {
        if (error instanceof HttpError) throw error
        // Handler exceptions can embed upstream tokens/host paths. Never serialize them to the phone.
        throw new HttpError(500, 'invoke_failed')
      } finally { this.activeInvokes-- }
      return
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed')
    let decoded: string
    try { decoded = decodeURIComponent(rawPath) } catch { throw new HttpError(400, 'invalid_path') }
    if (decoded.includes('\\') || decoded.includes(':') || decoded.includes('\0') || decoded.split('/').some(part => part === '..' || part === '.')) throw new HttpError(400, 'invalid_path')
    const file = resolve(this.root, '.' + (decoded === '/' ? '/index.html' : decoded))
    if (!inside(this.root, file) || !MIME[extname(file)]) throw new HttpError(404, 'not_found')
    try {
      const actual = await realpath(file)
      if (!inside(this.root, actual) || !(await stat(actual)).isFile() || (await lstat(file)).isSymbolicLink()) throw new Error()
      const bytes = await readFile(actual)
      response.writeHead(200, { 'Content-Type': MIME[extname(file)], 'Content-Length': bytes.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' })
      response.end(request.method === 'HEAD' ? undefined : bytes)
    } catch { throw new HttpError(404, 'not_found') }
  }
}
