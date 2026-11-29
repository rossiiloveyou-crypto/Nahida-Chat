import { BrowserWindow } from 'electron'
import { PHONE_PUSH_CHANNELS } from '@shared/phone'
import type { WebContentsLike } from '../chat/sink'
import { phoneSse, type PhoneSse } from './sse'

const channels = new Set(PHONE_PUSH_CHANNELS)
/** Only the HTTP path constructs this sender. Desktop IPC continues using its original sender. */
export function createPhoneSender(active: () => boolean, sse: PhoneSse = phoneSse): WebContentsLike {
  return {
    isDestroyed: () => !active(),
    send(channel, payload): void {
      if (!active() || !channels.has(channel)) return
      sse.publish(channel, payload)
      for (const window of BrowserWindow.getAllWindows()) {
        if (window.isDestroyed() || window.webContents.isDestroyed()) continue
        try { window.webContents.send(channel, payload) } catch { /* A closing window cannot block its siblings. */ }
      }
    }
  }
}
