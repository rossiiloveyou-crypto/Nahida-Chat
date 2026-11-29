import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { SETTINGS_NAV, type SettingsSectionId } from './nav'

/** 手机分区入口与桌面导航共用清单；断点显示由 CSS 负责。 */
export function SettingsSectionBar({ active }: { active: SettingsSectionId }) {
  const navigate = useNavigate()
  const activeItem = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const revealActive = () => {
      const item = activeItem.current
      // 桌面 display:none 时不滚动任何祖先；窗口缩到手机档时也恢复当前项。
      if (item && item.getClientRects().length > 0) {
        item.scrollIntoView({ inline: 'center', block: 'nearest' })
      }
    }
    revealActive()
    window.addEventListener('resize', revealActive)
    return () => window.removeEventListener('resize', revealActive)
  }, [active])

  return (
    <nav className="settings-section-bar" aria-label="设置分区" data-ui-region="C 手机设置分区">
      {SETTINGS_NAV.map((item) => (
        <button
          key={item.id}
          ref={item.id === active ? activeItem : undefined}
          type="button"
          className={'settings-nav__item sel-frame--stitch' + (item.id === active ? ' is-active' : '')}
          aria-current={item.id === active ? 'page' : undefined}
          data-ui-target={'设置分区：' + item.label}
          onClick={() => navigate('/settings/' + item.id)}
        >
          <span className="settings-nav__label"><strong>{item.label}</strong></span>
        </button>
      ))}
    </nav>
  )
}
