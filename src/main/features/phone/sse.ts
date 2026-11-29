import type { ServerResponse } from 'node:http'
import { PHONE_CHAT_CHANNELS, PHONE_PUSH_CHANNELS } from '@shared/phone'

interface Connection { deviceId: string; response: ServerResponse; close: () => void }
const channels = new Set(PHONE_PUSH_CHANNELS)
const chatChannels = new Set(PHONE_CHAT_CHANNELS)

/** Global publishers never rebroadcast to desktop: their callers already own that half. */
export class PhoneSse {
  private connections = new Set<Connection>()
  open(deviceId: string, response: ServerResponse): void {
    const previous = [...this.connections].filter(item => item.deviceId === deviceId)
    while (previous.length >= 2) previous.shift()!.close()
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'
    })
    response.socket?.setTimeout(0)
    response.flushHeaders()
    const write = (frame: string): void => {
      if (response.destroyed || response.writableEnded) { close(); return }
      try {
        // Bound slow clients; never drop selected deltas and then continue the same stream.
        if (response.writableLength + Buffer.byteLength(frame) > 1024 * 1024) { response.destroy(); close(); return }
        response.write(frame)
      } catch { response.destroy(); close() }
    }
    const close = (): void => {
      clearInterval(heartbeat)
      this.connections.delete(connection)
      if (!response.destroyed && !response.writableEnded) response.end()
    }
    const heartbeat = setInterval(() => write(': ping\nevent: ping\ndata: {}\n\n'), 15_000)
    heartbeat.unref()
    const connection: Connection = { deviceId, response, close }
    this.connections.add(connection)
    response.once('close', close)
    response.once('error', close)
    write(': connected\n\n')
  }
  publish(channel: string, payload: unknown): void {
    if (!channels.has(channel) || !this.connections.size) return
    // Session-level events require real ownership metadata; global events keep their native shape.
    if (chatChannels.has(channel) && (!payload || typeof payload !== 'object' ||
        typeof (payload as { sessionId?: unknown }).sessionId !== 'string')) return
    let frame: string
    try { frame = 'data: ' + JSON.stringify({ channel, payload }) + '\n\n' } catch { return }
    for (const connection of [...this.connections]) {
      const response = connection.response
      if (response.destroyed || response.writableEnded) { connection.close(); continue }
      try {
        if (response.writableLength + Buffer.byteLength(frame) > 1024 * 1024) { response.destroy(); connection.close(); continue }
        response.write(frame)
      } catch { response.destroy(); connection.close() }
    }
  }
  disconnect(deviceId?: string): void {
    for (const item of [...this.connections]) if (deviceId === undefined || item.deviceId === deviceId) item.close()
  }
  get size(): number { return this.connections.size }
}
export const phoneSse = new PhoneSse()
