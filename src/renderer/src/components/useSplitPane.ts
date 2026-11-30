import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import { DEFAULT_APPEARANCE } from '@shared/constants'
import type { AppearanceSettings } from '@shared/types'
import { useSettings } from '../features/settings/useSettings'

const RECENT_MIN = 224
const STORIES_MIN = 132
const ratioOf = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0.25, Math.min(0.75, value))
    : DEFAULT_APPEARANCE.storiesRatio

/** One transient drag value; the only persistent state is the host's appearance setting. */
export function useSplitPane() {
  const { settings, save, error } = useSettings()
  const containerRef = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(0)
  const [recentMin, setRecentMin] = useState(RECENT_MIN)
  const [draft, setDraft] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ id: number; y: number; ratio: number; value: number; height: number } | null>(null)
  const revision = useRef(0)
  const mounted = useRef(true)
  const pendingSave = useRef<Promise<unknown>>(Promise.resolve())
  const savedRatio = ratioOf(settings?.appearance.storiesRatio)

  useLayoutEffect(() => {
    const node = containerRef.current
    if (!node) return
    const measure = (): void => {
      const divider = node.querySelector<HTMLElement>('.sidebar-divider')
      setAvailable(Math.max(0, node.clientHeight - (divider?.offsetHeight ?? 0)))
      const pane = node.querySelector<HTMLElement>('#sidebar-recent-pane')
      const list = pane?.querySelector<HTMLElement>('.session-list')
      const rows = list?.querySelectorAll<HTMLElement>('.session-item')
      if (pane && list && rows && rows.length >= 4) {
        // Include the fixed heading, gaps, four complete rows and list padding.
        const bottomPadding = parseFloat(getComputedStyle(list).paddingBottom) || 0
        setRecentMin(Math.max(RECENT_MIN, Math.ceil(rows[3].getBoundingClientRect().bottom - pane.getBoundingClientRect().top + list.scrollTop + bottomPadding)))
      }
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    const observeRows = (): void => {
      observer.disconnect()
      observer.observe(node)
      node.querySelectorAll('.session-item').forEach((row, index) => { if (index < 4) observer.observe(row) })
      measure()
    }
    observeRows()
    const mutation = new MutationObserver(observeRows)
    mutation.observe(node, { childList: true, subtree: true })
    return () => { observer.disconnect(); mutation.disconnect() }
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; revision.current += 1 }
  }, [])

  const bounds = (height: number): [number, number] => {
    if (height < recentMin + STORIES_MIN) return [0.25, 0.75]
    return [Math.max(0.25, STORIES_MIN / height), Math.min(0.75, 1 - recentMin / height)]
  }
  const clamp = (value: number, height = available): number => {
    const [min, max] = bounds(height)
    return Math.max(min, Math.min(max, ratioOf(value)))
  }
  const ratio = clamp(draft ?? savedRatio)
  const [min, max] = bounds(available)

  const persist = (value: number): void => {
    if (!settings) return
    const current = ++revision.current
    setDraft(value)
    // Serialize rapid keyboard/releases; an old response must not replace a newer gesture.
    pendingSave.current = pendingSave.current.then(async () => {
      if (!mounted.current || revision.current !== current) return
      // The existing IPC type is shallow Partial<Settings>; the host merges appearance fields.
      // Send ONLY this field: a queued drag must never replay a stale theme from its closure.
      const appearance = { storiesRatio: value } satisfies Partial<AppearanceSettings>
      const ok = await save({ appearance: appearance as AppearanceSettings })
      if (ok && mounted.current && revision.current === current) setDraft(null)
    })
  }
  const cancel = (event: PointerEvent<HTMLDivElement>): void => {
    if (drag.current?.id !== event.pointerId) return
    drag.current = null
    setDragging(false)
    setDraft(null)
  }
  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (!settings || !event.isPrimary || event.button !== 0 || drag.current) return
    event.preventDefault()
    revision.current += 1
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    const height = Math.max(0, (containerRef.current?.clientHeight ?? 0) - event.currentTarget.offsetHeight)
    drag.current = { id: event.pointerId, y: event.clientY, ratio, value: ratio, height }
    setDraft(ratio)
    setDragging(true)
  }
  const move = (event: PointerEvent<HTMLDivElement>): number | null => {
    const start = drag.current
    if (!start || start.id !== event.pointerId || !start.height) return null
    const value = clamp(start.ratio - (event.clientY - start.y) / start.height, start.height)
    start.value = value
    setDraft(value)
    return value
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => { move(event) }
  const onPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    if (drag.current?.id !== event.pointerId) return
    const value = move(event) ?? drag.current.value
    drag.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    persist(value)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!settings || drag.current) return
    const step = event.shiftKey ? 0.1 : 0.02
    const value = event.key === 'ArrowUp' ? ratio + step
      : event.key === 'ArrowDown' ? ratio - step
      : event.key === 'Home' ? min
      : event.key === 'End' ? max : null
    if (value === null) return
    event.preventDefault()
    persist(clamp(value))
  }

  return {
    containerRef,
    error,
    style: { '--sidebar-recent-min': `${recentMin}px`, gridTemplateRows: `minmax(${recentMin}px, ${1 - ratio}fr) auto minmax(132px, ${ratio}fr)` } as CSSProperties,
    dividerProps: {
      ratio, min, max, dragging, disabled: !settings,
      onPointerDown, onPointerMove, onPointerUp,
      onPointerCancel: cancel, onLostPointerCapture: cancel, onKeyDown
    }
  }
}
