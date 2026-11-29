import type { HTMLAttributes } from 'react'

type Props = HTMLAttributes<HTMLDivElement> & {
  ratio: number
  min: number
  max: number
  dragging: boolean
  disabled: boolean
}

/** Pointer capture lives on this focusable separator for mouse, pen and real touch. */
export function SidebarDivider({ ratio, min, max, dragging, disabled, ...events }: Props) {
  return (
    <div
      {...events}
      className={'sidebar-divider' + (dragging ? ' is-dragging' : '')}
      role="separator"
      tabIndex={disabled ? -1 : 0}
      aria-label="调整最近与故事的高度"
      aria-orientation="horizontal"
      aria-controls="sidebar-recent-pane sidebar-stories-pane"
      aria-valuemin={Math.round(min * 100)}
      aria-valuemax={Math.round(max * 100)}
      aria-valuenow={Math.round(ratio * 100)}
      aria-valuetext={'故事占 ' + Math.round(ratio * 100) + '%；上下方向键调整'}
      aria-disabled={disabled}
      data-ui-target="调整最近与故事比例"
    >
      <span aria-hidden="true" />
    </div>
  )
}
