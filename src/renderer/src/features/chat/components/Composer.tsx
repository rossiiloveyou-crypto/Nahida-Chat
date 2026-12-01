import { IPC } from '@shared/ipc'
import { usePhoneChannel } from '../../../phone/usePhoneChannel'
import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { Ref } from 'react'

export interface ComposerHandle { fillOption: (text: string) => void }
import type { KeyboardEvent } from 'react'
import { INPUT_LENGTH_WARN } from '@shared/constants'
import type { PromptCharacter } from '@shared/types'
import { brandFor } from '../../../assets/nahida'
import { useTheme } from '../../settings/useTheme'
import { ComposerBar } from './ComposerBar'

interface ComposerProps {
  ref?: Ref<ComposerHandle>
  disabled: boolean
  streaming: boolean
  onSend: (content: string) => void
  /** 故事区旁白：不触发生成，只把内容追加为一条居中旁白 */
  onNarrate: (content: string) => void
  /** 只有故事会话才显示「对话 / 旁白」徽章 */
  canNarrate: boolean
  canPreSend: boolean
  preSend: boolean
  onPreSendChange: (enabled: boolean) => void
  onRequestReply: () => void
  onStop: () => void
  /** 还没有会话时，选择器改的是"下一句话用什么"，由 ChatPage 暂存 */
  draftProfileId: string | null
  draftModelId: string | null
  onPickModel: (profileId: string, modelId: string) => void
  modelLocked?: boolean
  /** 当前生效的工作区；同理由 ChatPage 解析后传进来 */
  workspaceId: string | null
  onPickWorkspace: (workspaceId: string) => void
  /** 角色：会话的 > 草稿的 > 设置里的新对话默认。名字给占位符，id 给选择器判选中 */
  characterId: string | null
  characterName: string
  characters: PromptCharacter[]
  onPickCharacter: (characterId: string) => void
  characterLocked: boolean
  /**
   * P6 G3：Agent 模式且零工作区 —— 整块输入区变成"点击即建区"的引导态。
   * 判据由 ChatPage 算，这里只负责呈现。
   */
  needsWorkspace: boolean
  /** 门禁态下点任意位置都走这个（复用 WorkspaceSection 的建区逻辑） */
  onCreateWorkspace: () => void
}

/**
 * 输入区。
 *
 * 这里刻意不设 maxLength：截断用户粘贴的长文本是最气人的一种"保护"，
 * 而且模型上下文早就比 8000 字大得多。只在超过阈值时把计数标红提醒。
 */
export function Composer({
  ref,
  disabled,
  streaming,
  onSend,
  onNarrate,
  canNarrate,
  canPreSend,
  preSend,
  onPreSendChange,
  onRequestReply,
  onStop,
  draftProfileId,
  draftModelId,
  onPickModel,
  modelLocked = false,
  workspaceId,
  onPickWorkspace,
  characterId,
  characterName,
  characters,
  onPickCharacter,
  characterLocked,
  needsWorkspace,
  onCreateWorkspace
}: ComposerProps) {
  const [value, setValue] = useState('')
  const [inputKind, setInputKind] = useState<'dialogue' | 'narration'>('dialogue')
  // 旁白只在故事会话可见；切去普通对话时必须回到「对话」，否则控件消失后仍可能走旁白分支。
  useEffect(() => {
    if (!canNarrate) setInputKind('dialogue')
  }, [canNarrate])
  const pickChannel = usePhoneChannel(IPC.workspacePickDir)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const optionValue = useRef<string | null>(null)
  const focusOption = useRef(false)
  useImperativeHandle(ref, () => ({ fillOption(text: string) {
    if (disabled || streaming || needsWorkspace) return
    if (value && value !== optionValue.current && !window.confirm('输入框已有内容，替换为所选选项？')) return
    optionValue.current = text
    focusOption.current = true
    setValue(text)
    // Also focus when choosing the same text twice (no state change).
    textareaRef.current?.focus()
    textareaRef.current?.setSelectionRange(text.length, text.length)
  } }), [disabled, streaming, needsWorkspace, value])
  useEffect(() => {
    if (!focusOption.current) return
    focusOption.current = false
    textareaRef.current?.focus()
    textareaRef.current?.setSelectionRange(value.length, value.length)
  }, [value])
  // 发送图标日夜成对；两张 SVG 的 viewBox 不同（40 vs 44），尺寸由 CSS 锁死
  const brand = brandFor(useTheme().resolved)

  useEffect(() => {
    const element = textareaRef.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = Math.min(element.scrollHeight, 168) + 'px'
  }, [value])

  const submittingNarration = canNarrate && inputKind === 'narration'

  const submit = (): void => {
    const text = value.trim()
    // needsWorkspace 也要拦：readOnly 只是不接受新输入，
    // 但"先打了字、再把工作区删空"这种情况 value 还在，回车/发送键必须无效。
    if (!text || disabled || streaming || needsWorkspace) return
    if (submittingNarration) onNarrate(text)
    else onSend(text)
    setValue('')
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
  }

  const over = value.length > INPUT_LENGTH_WARN

  return (
    <div className="composer" data-ui-region="C 输入区">
      {canPreSend && (
        <div className="composer__row" role="group" aria-label="回复方式">
          <button
            type="button"
            className={preSend ? 'composer__mode-btn is-active' : 'composer__mode-btn'}
            aria-pressed={preSend}
            data-ui-target="预发送开关"
            title="开启后，发送和 Enter 只追加消息；点击请求回复才生成"
            disabled={disabled || streaming || needsWorkspace}
            onClick={() => onPreSendChange(!preSend)}
          >
            {preSend ? '预发送：开' : '预发送：关'}
          </button>
          {preSend && (
            <button
              type="button"
              className="btn-primary"
              data-ui-target="请求回复"
              disabled={disabled || streaming || needsWorkspace}
              onClick={onRequestReply}
              title="仅回复已发送的内容，不会发送输入框草稿"
            >
              请求回复
            </button>
          )}
        </div>
      )}
      <div className="composer__row">
        {canNarrate && (
          <div className="composer__mode" role="group" aria-label="输入类型" data-ui-target="对话旁白切换">
            <button
              type="button"
              className={inputKind === 'dialogue' ? 'composer__mode-btn is-active' : 'composer__mode-btn'}
              aria-pressed={inputKind === 'dialogue'}
              onClick={() => setInputKind('dialogue')}
              disabled={disabled || streaming}
            >
              对话
            </button>
            <button
              type="button"
              className={inputKind === 'narration' ? 'composer__mode-btn is-active' : 'composer__mode-btn'}
              aria-pressed={inputKind === 'narration'}
              onClick={() => setInputKind('narration')}
              disabled={disabled || streaming}
            >
              旁白
            </button>
          </div>
        )}
        <div
          className={'composer__box' + (needsWorkspace ? ' is-gated' : '') + (submittingNarration ? ' is-narration' : '')}
          data-ui-target="输入框"
          onClick={needsWorkspace && !pickChannel.disabled ? onCreateWorkspace : undefined}
          aria-disabled={needsWorkspace && pickChannel.disabled}
          title={needsWorkspace ? pickChannel.title : undefined}
        >
        <textarea
          ref={textareaRef}
          className="composer__input"
          rows={1}
          value={value}
          /*
           * P6 G3 的实现要害：用 readOnly 而不是 disabled。
           * disabled 的元素**不接收点击事件**，点了没反应，也就没法实现"点一下就跳去建工作区"。
           * readOnly 保留焦点与点击，同时不接受输入。
           */
          readOnly={needsWorkspace}
          placeholder={
            needsWorkspace
              ? '先创建一个工作区，Agent 才能开始干活'
              : preSend
                ? '预发送：Enter 只追加内容，点击「请求回复」才生成…'
                : submittingNarration
                ? '写一段旁白，发送后不会触发模型…（Enter 发送 / Shift + Enter 换行）'
                : '给' + characterName + '发消息…（Enter 发送 / Shift + Enter 换行）'
          }
          onChange={(event) => { optionValue.current = null; setValue(event.target.value) }}
          onKeyDown={handleKeyDown}
        />
        {streaming ? (
          <button className="composer__action composer__action--stop" onClick={onStop} title="停止生成">
            ■
          </button>
        ) : (
          <button
            className={'composer__action' + (submittingNarration ? ' composer__action--narration' : '')}
            onClick={submit}
            disabled={disabled || needsWorkspace || !value.trim()}
            title={needsWorkspace ? '先创建一个工作区' : preSend ? '发送（只追加，不请求回复）' : submittingNarration ? '发送旁白' : '发送'}
            aria-label={preSend ? '发送（只追加）' : submittingNarration ? '发送旁白' : '发送'}
          >
            {/* 停止按钮仍用 Unicode ■：资产包 55 个文件里没有 stop 图标，
                硬套发送图标会让人误读成"再发一次"（PHASE-2 §十二 有意保留） */}
            {submittingNarration ? (
              <span className="composer__action-text">旁</span>
            ) : (
              <img className="composer__action-icon" src={brand.send} alt="" aria-hidden="true" />
            )}
          </button>
          )}
        </div>
      </div>
      <ComposerBar
        disabled={disabled}
        streaming={streaming}
        draftProfileId={draftProfileId}
        draftModelId={draftModelId}
        onPickModel={onPickModel}
        modelLocked={modelLocked}
        workspaceId={workspaceId}
        onPickWorkspace={onPickWorkspace}
        characterId={characterId}
        characterName={characterName}
        characters={characters}
        onPickCharacter={onPickCharacter}
        characterLocked={characterLocked}
      />
      <div className="composer__hint">
        <span>
          {preSend ? 'Enter / 发送：只追加；请求回复：生成一次（不发送草稿）' : submittingNarration ? '旁白不触发生成，会随下一次对话作为系统提示下发给模型' : '内容仅保存在本机 userData 目录'}
        </span>
        <span className={over ? 'composer__count is-over' : 'composer__count'}>
          {value.length.toLocaleString()}
          {over ? ' 字（超出常规范畴，注意模型上下文）' : ' 字'}
        </span>
      </div>
    </div>
  )
}
