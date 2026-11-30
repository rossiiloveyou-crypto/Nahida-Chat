import { StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import { createWebNahidaApi, PhoneUnauthorizedError, tokenStore } from './phone/nahida-web'
import { showPairingScreen } from './phone/pairing'
import './styles/tokens.css'
import './styles/global.css'

const container = document.getElementById('root')
if (!container) throw new Error('缺少 #root 挂载点')
const mountPoint = container
let root: Root | undefined

function mountApp(): void {
  root = createRoot(mountPoint)
  root.render(
    <StrictMode>
      <HashRouter>
        <App />
      </HashRouter>
    </StrictMode>
  )
}

// Both transports supply a synchronous theme before React's first frame.
function applyTheme(theme: 'light' | 'dark'): void {
  if (theme === 'dark') document.documentElement.dataset.theme = 'dark'
}

if (window.nahida) {
  applyTheme(window.nahida.initialTheme)
  mountApp()
} else if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
  let pairing = false
  const returnToPairing = (): void => {
    if (pairing) return
    pairing = true
    root?.unmount()
    root = undefined
    showPairingScreen(mountPoint)
  }
  window.nahida = createWebNahidaApi(returnToPairing)
  applyTheme(window.nahida.initialTheme)
  tokenStore.consumeHash()
  {
    // A stale token must never mount a business shell.
    void tokenStore.establishSession().then(() => window.nahida.app.info()).then(() => {
      if (!pairing) mountApp()
    }).catch((error: unknown) => {
      if (error instanceof PhoneUnauthorizedError) { returnToPairing(); return }
      mountPoint.replaceChildren()
      const message = document.createElement('p')
      message.textContent = '连接暂时中断，请重试。'
      const retry = document.createElement('button')
      retry.textContent = '重新连接'
      retry.onclick = () => window.location.reload()
      mountPoint.append(message, retry)
    })
  }
} else {
  container.innerHTML =
    '<div style="padding:40px;font-family:sans-serif;line-height:1.7">预加载脚本未注入，应用无法启动。<br/>请通过 pnpm dev 或打包后的可执行文件启动。</div>'
}
