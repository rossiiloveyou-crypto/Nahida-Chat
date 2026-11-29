import { ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { PhoneControl, PhoneStatus } from '@shared/phone'
import { phoneService } from '../features/phone/service'

export function registerPhoneIpcHandlers(): void {
  ipcMain.handle(IPC.phoneStatus, (): PhoneStatus => phoneService.status())
  ipcMain.handle(IPC.phoneControl, (_event, command: PhoneControl): Promise<PhoneStatus> => phoneService.control(command))
}
