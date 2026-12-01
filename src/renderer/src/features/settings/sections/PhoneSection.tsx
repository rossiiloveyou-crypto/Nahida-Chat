import { IPC } from '@shared/ipc'
import { usePhoneChannel } from '../../../phone/usePhoneChannel'
import { useEffect, useRef, useState } from 'react'
import type { PhoneControl, PhoneStatus } from '@shared/phone'

const message = (cause: unknown): string => cause instanceof Error ? cause.message : String(cause)
const date = (value: number): string => new Date(value).toLocaleString()

/** Desktop-only management surface. All service state comes from the existing preload API. */
export function PhoneSection() {
  const statusChannel = usePhoneChannel(IPC.phoneStatus)
  const controlChannel = usePhoneChannel(IPC.phoneControl)
  const [status, setStatus] = useState<PhoneStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const [now, setNow] = useState(Date.now())
  const alive = useRef(false)
  const busy = useRef(false)
  const version = useRef(0)

  useEffect(() => {
    if (statusChannel.disabled) return
    alive.current = true
    let reading = false
    const refresh = async (): Promise<void> => {
      if (reading || busy.current) return
      reading = true
      const requested = version.current
      try {
        const next = await window.nahida.phone.status()
        if (alive.current && requested === version.current) { setStatus(next); setError(null) }
      } catch (cause) {
        if (alive.current && requested === version.current) {
          setStatus(null); setError(message(cause))
        }
      } finally { reading = false }
    }
    void refresh()
    const poll = window.setInterval(() => void refresh(), 2000)
    const clock = window.setInterval(() => setNow(Date.now()), 1000)
    return () => {
      alive.current = false
      version.current++
      window.clearInterval(poll); window.clearInterval(clock)
    }
  }, [statusChannel.disabled])

  const control = async (command: PhoneControl): Promise<void> => {
    if (busy.current || controlChannel.disabled) return
    busy.current = true
    version.current++
    setPending(true); setActionError(null); setNotice('')
    try {
      const next = await window.nahida.phone.control(command)
      if (alive.current) { setStatus(next); setError(null); setNow(Date.now()) }
    } catch (cause) {
      if (alive.current) setActionError(message(cause))
    } finally {
      busy.current = false
      if (alive.current) setPending(false)
    }
  }

  const copy = async (url: string): Promise<void> => {
    setNotice(''); setActionError(null)
    try { await navigator.clipboard.writeText(url); if (alive.current) setNotice('地址已复制') }
    catch (cause) { if (alive.current) setActionError('复制失败，请选中地址手动复制：' + message(cause)) }
  }
  const enabled = status?.enabled === true
  const seconds = enabled && status.expiresAt !== null ? Math.max(0, Math.ceil((status.expiresAt - now) / 1000)) : 0
  const unavailable = pending || status === null

  return <>
    <div className="settings-page__head" data-ui-target="手机连接页头">
      {statusChannel.title && <p role="status">{statusChannel.title}</p>}
      <h1>手机连接</h1><p>用手机浏览器操作这台电脑上的 Nahida Chat。电脑需保持运行，数据仍保存在电脑上。</p>
    </div>
    <section className="setting-group" data-ui-target="手机访问开关区">
      <h3 className="setting-group__title">手机访问</h3>
      <label className="setting-toggle" data-ui-target="手机访问开关">
        <input type="checkbox" checked={enabled} disabled={unavailable || controlChannel.disabled} title={controlChannel.title}
          onChange={event => void control({ action: event.target.checked ? 'enable' : 'disable' })} />
        <span>开启局域网手机访问</span>
      </label>
      <p className="hint-text">{status === null ? (error ? '状态读取失败，正在重试…' : '正在读取状态…') : enabled ? '已开启 · 端口 ' + status.port : '未开启'}</p>
      {error && <p role="alert" className="hint-text hint-text--error">读取失败：{error}</p>}
      {actionError && <p role="alert" className="hint-text hint-text--error">操作失败：{actionError}</p>}
      {notice && <p role="status" className="hint-text">{notice}</p>}
    </section>
    <section className="setting-group" data-ui-target="手机地址区">
      <h3 className="setting-group__title">连接地址</h3>
      {!enabled ? <p className="hint-text">{status ? '未开启手机访问' : '等待服务状态'}</p> : status.urls.length === 0
        ? <p className="hint-text">没有可用的局域网地址，请检查电脑网络与网卡。</p>
        : status.urls.map(url => <div key={url} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
          <input className="field__control" aria-label="手机连接地址" data-ui-target="手机连接地址" readOnly value={url}
            style={{ flex: 1, minWidth: 0, userSelect: 'text' }} onFocus={event => event.target.select()} />
          <button type="button" className="theme-option sel-frame--stitch" data-ui-target="复制手机地址" onClick={() => void copy(url)}>复制</button>
        </div>)}
      {enabled && status.localUrl && <div data-ui-target="本机自测行" className="hint-text" style={{ marginTop: 16 }}>
        <p>仅本机自测 · 手机打不开</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <input className="field__control" aria-label="本机自测地址" data-ui-target="本机自测地址" readOnly value={status.localUrl}
            style={{ flex: 1, minWidth: 0, userSelect: 'text', fontSize: 'inherit', color: 'inherit' }} onFocus={event => event.target.select()} />
          <button type="button" className="theme-option sel-frame--stitch" data-ui-target="复制本机自测地址" onClick={() => void copy(status.localUrl!)}>复制</button>
        </div>
      </div>}
    </section>
    <section className="setting-group" data-ui-target="手机配对码区">
      <h3 className="setting-group__title">配对码</h3>
      <output data-ui-target="手机配对码" style={{ fontSize: 28, letterSpacing: 6, userSelect: 'text' }}>{enabled ? status.pairingCode ?? '--' : '--'}</output>
      <p className="hint-text" data-ui-target="配对码倒计时">{enabled ? seconds > 0
        ? '剩余有效时间 ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
        : '已过期，点换一个' : '开启后显示配对码'}</p>
      <button type="button" className="theme-option sel-frame--stitch" data-ui-target="更换手机配对码" disabled={unavailable || !enabled || controlChannel.disabled} title={controlChannel.title}
        onClick={() => {
          if (status && status.devices.length > 0 && !window.confirm('换码会同时撤销所有已配对设备，手机需要重新配对。继续？')) return
          void control({ action: 'rotate-token' })
        }}>换一个</button>
      <p className="hint-text">换码会使已配对设备下线并要求重新配对。配对成功或到期后，系统也会自动更新短码。</p>
    </section>
    <section className="setting-group" data-ui-target="手机设备区">
      <h3 className="setting-group__title">已配对设备</h3>
      {(!enabled || status.devices.length === 0) ? <p className="hint-text">还没有手机连过</p>
        : status.devices.map(device => <div key={device.id} data-ui-target="已配对手机" style={{ marginBottom: 16, overflowWrap: 'anywhere' }}>
          <strong>{device.name}</strong>
          <p className="hint-text">建立时间：{date(device.createdAt)}<br />最后活跃：{date(device.lastSeenAt)}</p>
          <button type="button" className="theme-option sel-frame--stitch" data-ui-target="撤销手机设备" disabled={pending || controlChannel.disabled} title={controlChannel.title}
            onClick={() => {
              if (window.confirm('撤销设备「' + device.name + '」？该设备将立即断开，之后需重新配对。')) void control({ action: 'revoke', id: device.id })
            }}>撤销</button>
        </div>)}
    </section>
    <section className="setting-group" data-ui-target="手机连接引导">
      <h3 className="setting-group__title">如何连接</h3>
      <ol className="hint-text"><li>手机与电脑连同一个 Wi-Fi。</li><li>手机浏览器打开上面的局域网地址。</li><li>输入电脑上显示的配对码。</li></ol>
    </section>
  </>
}
