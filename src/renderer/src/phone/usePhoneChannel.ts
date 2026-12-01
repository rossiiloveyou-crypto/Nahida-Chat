import { PHONE_CHANNEL_MATRIX } from '@shared/phoneChannels.generated'

/** The desktop preload retains its original capabilities; HTTP uses the audited matrix. */
export function usePhoneChannel(channel: string): { disabled: boolean; title: string | undefined } {
  const row = PHONE_CHANNEL_MATRIX.find(item => item.channel === channel)
  const disabled = window.__ncPhone?.transport === 'http' && row?.status !== 'allowed'
  return { disabled, title: disabled ? (row?.reason || '该功能需在桌面端操作') : undefined }
}
