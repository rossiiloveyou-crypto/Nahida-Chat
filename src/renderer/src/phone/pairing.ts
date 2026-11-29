import { tokenStore } from './nahida-web'

/** Pair before React mounts; no server text or business data is inserted here. */
export function showPairingScreen(container: HTMLElement): void {
  container.replaceChildren()
  const panel = document.createElement('main')
  panel.dataset.uiRegion = 'P 手机配对'
  panel.dataset.phonePairing = ''
  panel.style.cssText = 'min-height:100%;display:grid;place-content:center;padding:24px;box-sizing:border-box;'
  const form = document.createElement('form')
  form.style.cssText = 'display:grid;gap:16px;width:min(340px,calc(100vw - 48px));color:var(--nc-text);font-family:var(--nc-font);'
  const heading = document.createElement('h1')
  heading.textContent = '连接 Nahida Chat'
  heading.style.cssText = 'font-size:24px;margin:0;'
  const description = document.createElement('p')
  description.textContent = '输入电脑端显示的 6 位配对码。'
  description.style.cssText = 'margin:0;line-height:1.7;color:var(--nc-text-secondary);'
  const codeLabel = document.createElement('label')
  codeLabel.textContent = '配对码'
  const code = document.createElement('input')
  code.id = 'nc-phone-code'
  code.name = 'code'
  code.type = 'text'
  code.inputMode = 'numeric'
  code.autocomplete = 'one-time-code'
  code.pattern = '[0-9]{6}'
  code.maxLength = 6
  code.required = true
  code.dataset.uiTarget = '手机配对码'
  codeLabel.htmlFor = code.id
  const nameLabel = document.createElement('label')
  nameLabel.textContent = '设备名称'
  const name = document.createElement('input')
  name.id = 'nc-phone-name'
  name.name = 'name'
  name.type = 'text'
  name.autocomplete = 'off'
  name.maxLength = 80
  name.value = '手机浏览器'
  name.dataset.uiTarget = '手机设备名称'
  nameLabel.htmlFor = name.id
  for (const input of [code, name]) input.style.cssText = 'width:100%;box-sizing:border-box;padding:12px;font:inherit;font-size:16px;border:1px solid var(--nc-border-strong);border-radius:var(--nc-radius-sm);background:var(--nc-surface);color:var(--nc-text);'
  const button = document.createElement('button')
  button.type = 'submit'
  button.textContent = '配对连接'
  button.dataset.uiTarget = '手机配对连接'
  button.style.cssText = 'padding:12px;font:inherit;cursor:pointer;border:1px solid var(--nc-border-strong);border-radius:var(--nc-radius-sm);background:var(--nc-accent-soft);color:var(--nc-text);'
  const error = document.createElement('p')
  error.setAttribute('role', 'alert')
  error.setAttribute('aria-live', 'polite')
  error.style.cssText = 'min-height:1.7em;margin:0;line-height:1.7;color:var(--nc-danger);'
  let busy = false
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (busy) return
    if (!/^[0-9]{6}$/.test(code.value)) { error.textContent = '配对码无效或已过期'; return }
    busy = true
    button.disabled = true
    error.textContent = ''
    void (async () => {
      try {
        const response = await window.fetch('/api/pair', {
          method: 'POST', cache: 'no-store', credentials: 'omit', redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: code.value, name: name.value.trim() })
        })
        if (!response.ok) throw new Error('pair_failed')
        const paired: unknown = await response.json()
        if (!paired || typeof paired !== 'object' || !('token' in paired) || typeof paired.token !== 'string') throw new Error('pair_failed')
        tokenStore.set(paired.token)
        window.location.reload()
      } catch {
        error.textContent = '配对码无效或已过期'
      } finally {
        busy = false
        button.disabled = false
      }
    })()
  })
  form.append(heading, description, codeLabel, code, nameLabel, name, button, error)
  panel.append(form)
  container.append(panel)
  code.focus()
}
