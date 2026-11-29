import { useCallback, useEffect, useRef, useState } from 'react'

/** Keep this breakpoint in sync with the literal CSS media query (CSS vars cannot select media). */
const PHONE_QUERY = '(max-width: 720px)'
const DRAWER_ENTRY = '__ncPhoneDrawer'

export function useMobileChatLayout() {
  const [mobile, setMobile] = useState(() => window.matchMedia(PHONE_QUERY).matches)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const shellRef = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const closing = useRef(false)
  const afterClose = useRef<(() => void) | undefined>(undefined)

  const closeDrawer = useCallback((after?: () => void) => {
    if (closing.current) return
    setDrawerOpen(false)
    if (history.state?.[DRAWER_ENTRY]) {
      closing.current = true
      afterClose.current = after
      history.back()
    } else {
      after?.()
    }
  }, [])

  const openDrawer = useCallback(() => {
    if (!window.matchMedia(PHONE_QUERY).matches || closing.current || history.state?.[DRAWER_ENTRY]) return
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    history.pushState({ ...history.state, [DRAWER_ENTRY]: true }, '', location.href)
    setDrawerOpen(true)
  }, [])

  useEffect(() => {
    const media = window.matchMedia(PHONE_QUERY)
    const onMedia = () => {
      setMobile(media.matches)
      if (!media.matches) closeDrawer()
    }
    const onPop = () => {
      setDrawerOpen(!!history.state?.[DRAWER_ENTRY] && media.matches)
      if (!history.state?.[DRAWER_ENTRY]) {
        setDrawerOpen(false)
        closing.current = false
        const next = afterClose.current
        afterClose.current = undefined
        next?.()
      }
    }
    media.addEventListener('change', onMedia)
    window.addEventListener('popstate', onPop)
    onMedia()
    return () => {
      media.removeEventListener('change', onMedia)
      window.removeEventListener('popstate', onPop)
      if (history.state?.[DRAWER_ENTRY]) {
        const state = { ...history.state }
        delete state[DRAWER_ENTRY]
        history.replaceState(state, '', location.href)
      }
    }
  }, [closeDrawer])

  useEffect(() => {
    const shell = shellRef.current
    if (!shell) return
    const sidebar = shell.querySelector<HTMLElement>('.sidebar')
    const main = shell.querySelector<HTMLElement>('.app-main')
    if (sidebar) sidebar.inert = mobile && !drawerOpen
    if (main) main.inert = mobile && drawerOpen
    if (mobile && drawerOpen) sidebar?.querySelector<HTMLButtonElement>('.phone-drawer-close')?.focus()
    else if (mobile) returnFocus.current?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (!mobile || !drawerOpen) return
      if (event.key === 'Escape') { event.preventDefault(); closeDrawer(); return }
      if (event.key !== 'Tab' || !sidebar) return
      const targets = Array.from(sidebar.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, select, textarea, [tabindex="0"]'))
        .filter(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
      const first = targets[0], last = targets[targets.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      if (sidebar) sidebar.inert = false
      if (main) main.inert = false
      window.removeEventListener('keydown', onKey)
    }
  }, [mobile, drawerOpen, closeDrawer])

  useEffect(() => {
    const root = document.documentElement
    if (!mobile) return
    const viewport = window.visualViewport
    let frame = 0
    let restingHeight = window.innerHeight
    let lastWidth = window.innerWidth
    let wasKeyboard = false
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const focused = document.activeElement instanceof HTMLElement &&
          document.activeElement.matches('textarea, input:not([type="button"]), [contenteditable="true"]')
        if (lastWidth !== window.innerWidth) { restingHeight = window.innerHeight; lastWidth = window.innerWidth }
        if (!focused) restingHeight = window.innerHeight
        const height = viewport && viewport.scale === 1 ? Math.min(window.innerHeight, viewport.height) : window.innerHeight
        const top = viewport && viewport.scale === 1 ? viewport.offsetTop : 0
        const keyboard = !!focused && restingHeight - height > 100
        // Main path: resizes-content + dvh. Only constrain the shell when the visual viewport differs.
        if (viewport && viewport.scale === 1 && (height < window.innerHeight - 1 || top > 1)) {
          root.style.setProperty('--nc-phone-viewport-height', height + 'px')
          root.style.setProperty('--nc-phone-viewport-top', top + 'px')
        } else {
          root.style.removeProperty('--nc-phone-viewport-height')
          root.style.removeProperty('--nc-phone-viewport-top')
        }
        root.dataset.phoneKeyboard = keyboard ? 'open' : 'closed'
        if (keyboard !== wasKeyboard) window.dispatchEvent(new Event('nc:mobile-viewport'))
        wasKeyboard = keyboard
      })
    }
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    window.addEventListener('focusin', update)
    window.addEventListener('focusout', update)
    update()
    return () => {
      cancelAnimationFrame(frame)
      viewport?.removeEventListener('resize', update)
      viewport?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      window.removeEventListener('focusin', update)
      window.removeEventListener('focusout', update)
      root.style.removeProperty('--nc-phone-viewport-height')
      root.style.removeProperty('--nc-phone-viewport-top')
      delete root.dataset.phoneKeyboard
    }
  }, [mobile])

  return { shellRef, mobile, drawerOpen, openDrawer, closeDrawer }
}
