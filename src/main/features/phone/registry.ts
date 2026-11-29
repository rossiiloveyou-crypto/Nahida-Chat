import { ipcMain } from 'electron'
import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import type { WebContentsLike } from '../chat/sink'

type Listener = (event: IpcMainInvokeEvent, ...args: any[]) => any
export const registry = new Map<string, Listener>()
let owner: IpcMain | undefined
let installedHandle: IpcMain['handle'] | undefined
let installedRemove: IpcMain['removeHandler'] | undefined

/** Install before every registration. Preserve listener identity and Electron rejection semantics. */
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
    handle.call(target, channel, listener)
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

/** HTTP supplies its own fanout sender; desktop registration retains the original event. */
export function phoneEventStub(sender: WebContentsLike = { isDestroyed: () => true, send: () => {} }): IpcMainInvokeEvent {
  return { sender } as IpcMainInvokeEvent
}

export async function dispatch(channel: string, args: unknown[], eventStub = phoneEventStub()): Promise<unknown> {
  const listener = registry.get(channel)
  if (!listener) throw new Error('Phone handler not registered')
  return listener(eventStub, ...args)
}
