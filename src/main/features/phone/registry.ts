import { ipcMain } from 'electron'
import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import type { WebContentsLike } from '../chat/sink'
import { IPC } from '@shared/ipc'
import { createFanoutSender } from './fanout'

// Only stream producers need a synthetic sender; other handlers need real Electron identity.
const streamProducers = new Set<string>([IPC.chatSend, IPC.chatRequestReply, IPC.chatRetry, IPC.chatResend])

type Listener = (event: IpcMainInvokeEvent, ...args: any[]) => any
export const registry = new Map<string, Listener>()
let owner: IpcMain | undefined
let installedHandle: IpcMain['handle'] | undefined
let installedRemove: IpcMain['removeHandler'] | undefined

/** Install before every registration. Keep original dispatch listeners and Electron rejection semantics. */
export function installPhoneRegistry(target: IpcMain = ipcMain): void {
  if (owner) {
    if (owner !== target || target.handle !== installedHandle || target.removeHandler !== installedRemove) {
      throw new Error('Phone registry ownership changed')
    }
    return
  }
  const handle = target.handle
  const remove = target.removeHandler
  const wrapped: IpcMain['handle'] = (channel, listener) => {
    handle.call(target, channel, streamProducers.has(channel) ? (event, ...args) => {
      const sender = createFanoutSender(() => !event.sender.isDestroyed())
      const fanoutEvent = new Proxy(event, {
        get: (original, key) => key === 'sender' ? sender : Reflect.get(original, key, original)
      })
      return listener(fanoutEvent, ...args)
    } : listener)
    registry.set(channel, listener)
  }
  const wrappedRemove: IpcMain['removeHandler'] = channel => {
    remove.call(target, channel)
    registry.delete(channel)
  }
  try {
    target.handle = wrapped
    target.removeHandler = wrappedRemove
    if (target.handle !== wrapped || target.removeHandler !== wrappedRemove) throw new Error('Read-only IPC registry')
  } catch (error) {
    if (target.handle === wrapped) target.handle = handle
    if (target.removeHandler === wrappedRemove) target.removeHandler = remove
    throw error
  }
  owner = target
  installedHandle = wrapped
  installedRemove = wrappedRemove
}

/** HTTP supplies the same fanout sender; dispatch retains the original listener to avoid double fanout. */
export function phoneEventStub(sender: WebContentsLike = { isDestroyed: () => true, send: () => {} }): IpcMainInvokeEvent {
  return { sender } as IpcMainInvokeEvent
}

export async function dispatch(channel: string, args: unknown[], eventStub = phoneEventStub()): Promise<unknown> {
  const listener = registry.get(channel)
  if (!listener) throw new Error('Phone handler not registered')
  return listener(eventStub, ...args)
}
