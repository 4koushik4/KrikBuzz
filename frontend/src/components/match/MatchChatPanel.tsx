import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MessagesSquare, Send, Smile, SmilePlus, TriangleAlert, X } from 'lucide-react'
import { ApiError, api } from '../../lib/api'
import { providerBackendMatchId } from '../../lib/cricket-api'
import { connectLiveMatch } from '../../lib/socket'
import type { ChatMessage, ChatReactionKey, ChatReactionSummary } from '../../lib/types'
import { avatarTone, cn, initials, relativeTime } from '../../lib/utils'
import { useAuth, useAuthStore } from '../../store/auth'
import { Button, buttonStyles } from '../ui/Button'
import { Textarea } from '../ui/Input'

const MAX_LENGTH = 280

interface ReactionOption {
  key: ChatReactionKey
  label: string
  glyph: string
  badge?: boolean
  badgeClass?: string
}

const REACTION_OPTIONS: ReactionOption[] = [
  { key: 'fire', label: 'Fire', glyph: '🔥' },
  { key: 'clap', label: 'Clap', glyph: '👏' },
  { key: 'six', label: 'Six', glyph: '6', badge: true, badgeClass: 'bg-primary text-primary-foreground' },
  { key: 'four', label: 'Four', glyph: '4', badge: true, badgeClass: 'bg-accent text-white' },
  { key: 'wicket', label: 'Cricket', glyph: '🏏' },
  { key: 'laugh', label: 'Laugh', glyph: '😂' },
]

interface QuickEmojiOption {
  id: string
  label: string
  glyph: string
  burstToken: string
  badge?: boolean
  badgeClass?: string
}

const QUICK_EMOJI_BAR: QuickEmojiOption[] = [
  { id: 'fire', label: 'Fire', glyph: '🔥', burstToken: '🔥' },
  { id: 'clap', label: 'Clap', glyph: '👏', burstToken: '👏' },
  { id: 'six', label: 'Six', glyph: '6', burstToken: '6', badge: true, badgeClass: 'bg-primary text-primary-foreground' },
  { id: 'four', label: 'Four', glyph: '4', burstToken: '4', badge: true, badgeClass: 'bg-accent text-white' },
  { id: 'wicket', label: 'Cricket', glyph: '🏏', burstToken: '🏏' },
  { id: 'party', label: 'Celebrate', glyph: '🎉', burstToken: '🎉' },
  { id: 'laugh', label: 'Laugh', glyph: '😂', burstToken: '😂' },
  { id: 'wow', label: 'Wow', glyph: '😮', burstToken: '😮' },
  { id: 'muscle', label: 'Power', glyph: '💪', burstToken: '💪' },
  { id: 'trophy', label: 'Trophy', glyph: '🏆', burstToken: '🏆' },
  { id: 'heart', label: 'Love', glyph: '❤️', burstToken: '❤️' },
  { id: 'hands', label: 'Praise', glyph: '🙌', burstToken: '🙌' },
]

const QUICK_EMOJI_BY_TOKEN = new Map(QUICK_EMOJI_BAR.map((item) => [item.burstToken, item]))

const REACTION_BY_KEY = new Map(REACTION_OPTIONS.map((item) => [item.key, item]))

function ReactionGlyph({ option, size = 'sm' }: { option: ReactionOption | QuickEmojiOption; size?: 'xs' | 'sm' }) {
  if (option.badge) {
    return (
      <span
        className={cn(
          'inline-flex items-center justify-center rounded-full font-display font-extrabold leading-none',
          size === 'xs' ? 'size-4 text-[10px]' : 'size-6 text-xs',
          option.badgeClass,
        )}
      >
        {option.glyph}
      </span>
    )
  }
  return <span className={cn('leading-none', size === 'xs' ? 'text-xs' : 'text-lg')}>{option.glyph}</span>
}

function toggleLocalReaction(
  reactions: ChatReactionSummary[] | undefined,
  key: ChatReactionKey,
  userId: string,
): ChatReactionSummary[] {
  const map = new Map<ChatReactionKey, string[]>()
  for (const entry of reactions ?? []) {
    map.set(entry.key, [...entry.userIds])
  }
  const current = map.get(key) ?? []
  const exists = current.includes(userId)
  const next = exists ? current.filter((id) => id !== userId) : [...current, userId]
  if (next.length === 0) map.delete(key)
  else map.set(key, next)

  const out: ChatReactionSummary[] = []
  for (const option of REACTION_OPTIONS) {
    const ids = map.get(option.key)
    if (ids && ids.length > 0) out.push({ key: option.key, count: ids.length, userIds: ids })
  }
  return out
}

interface FloatingBurst {
  id: string
  glyph: string
  badge?: boolean
  badgeClass?: string
  rightPct: number
  driftX: number
  driftEndX: number
  delayMs: number
  scale: number
}

/**
 * Fan chat scoped to one match with distinct user avatars, per-message
 * cricket reactions (fire, claps, 6, 4, cricket, laugh), and a JioHotstar-style
 * quick emoji bar above the input that floats live reactions across the room
 * without posting clutter messages into chat history.
 */
export function MatchChatPanel({ matchId, loginNext }: { matchId: string; loginNext?: string }) {
  const { user, isAuthenticated, token } = useAuth()
  const queryClient = useQueryClient()
  const isProviderMatch = matchId !== 'demo'
  const backendId = isProviderMatch ? providerBackendMatchId(matchId) : matchId
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pickerMessageId, setPickerMessageId] = useState<string | null>(null)
  const [emojiBarOpen, setEmojiBarOpen] = useState(false)
  const [reactHint, setReactHint] = useState<string | null>(null)
  const [bursts, setBursts] = useState<FloatingBurst[]>([])
  const burstSeqRef = useRef(0)
  const seenBurstIdsRef = useRef<Set<string>>(new Set())
  const listRef = useRef<HTMLDivElement>(null)

  const { data } = useQuery({
    queryKey: ['chat', backendId],
    queryFn: () => api.chatHistory(backendId),
    refetchInterval: 4000,
  })
  const chats = data?.messages ?? []

  useEffect(() => {
    setText('')
    setError(null)
    setPickerMessageId(null)
    setEmojiBarOpen(false)
    setReactHint(null)
  }, [backendId])

  // Real-time fan messages and reactions for this match's own room.
  useEffect(() => {
    if (!token) return
    const connection = connectLiveMatch({
      matchId: backendId,
      since: 0,
      getToken: () => useAuthStore.getState().token,
      onEvent: (event) => {
        if (event.type === 'chat') {
          queryClient.setQueryData<{ messages: ChatMessage[] }>(['chat', backendId], (previous) => {
            const messages = previous?.messages ?? []
            if (messages.some((message) => message.id === event.message.id)) return previous ?? { messages }
            return { messages: [...messages, event.message].slice(-120) }
          })
        } else if (event.type === 'chat_reaction') {
          queryClient.setQueryData<{ messages: ChatMessage[] }>(['chat', backendId], (previous) => {
            if (!previous) return previous
            return {
              messages: previous.messages.map((message) =>
                message.id === event.messageId ? { ...message, reactions: event.reactions } : message,
              ),
            }
          })
        } else if (event.type === 'chat_burst') {
          if (seenBurstIdsRef.current.has(event.id)) return
          const option = QUICK_EMOJI_BY_TOKEN.get(event.emoji)
          spawnBurstStream(
            option?.glyph ?? event.emoji,
            option?.badge,
            option?.badgeClass,
            event.id,
          )
        }
      },
      onStatus: () => undefined,
    })
    return () => connection.close()
  }, [backendId, token, queryClient])

  useEffect(() => {
    const element = listRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [chats.length])

  function spawnBurstStream(glyph: string, badge?: boolean, badgeClass?: string, burstId?: string) {
    const baseId = burstId ?? `local-${Date.now().toString(36)}-${++burstSeqRef.current}`
    seenBurstIdsRef.current.add(baseId)
    if (seenBurstIdsRef.current.size > 80) {
      const oldest = seenBurstIdsRef.current.values().next().value
      if (oldest) seenBurstIdsRef.current.delete(oldest)
    }

    const baseRight = 6 + Math.random() * 14
    const clones: FloatingBurst[] = [0, 1, 2].map((index) => {
      const driftX = (index % 2 === 0 ? 1 : -1) * (12 + Math.random() * 18)
      return {
        id: `${baseId}-${index}`,
        glyph,
        badge,
        badgeClass,
        rightPct: Math.min(34, Math.max(4, baseRight + (index - 1) * 5)),
        driftX,
        driftEndX: driftX * 0.45 + (Math.random() - 0.5) * 14,
        delayMs: index * 120,
        scale: index === 0 ? 1.15 : 0.78 + Math.random() * 0.16,
      }
    })

    setBursts((prev) => [...prev.slice(-24), ...clones])
    const ids = new Set(clones.map((c) => c.id))
    window.setTimeout(() => {
      setBursts((prev) => prev.filter((item) => !ids.has(item.id)))
    }, 2500)
  }

  async function sendPayload(value: string, clearComposer: boolean) {
    if (!value || sending || !isAuthenticated) return
    setSending(true)
    setError(null)
    try {
      const response = await api.sendChat(backendId, value)
      queryClient.setQueryData<{ messages: ChatMessage[] }>(['chat', backendId], (previous) => {
        const messages = previous?.messages ?? []
        if (messages.some((message) => message.id === response.message.id)) return previous ?? { messages }
        return { messages: [...messages, response.message].slice(-120) }
      })
      if (clearComposer) setText('')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Your message could not be sent. Please try again.')
    } finally {
      setSending(false)
    }
  }

  function handleQuickEmoji(option: QuickEmojiOption) {
    setEmojiBarOpen(false)
    setReactHint(null)
    const localId = `b-${Date.now().toString(36)}-${++burstSeqRef.current}-${Math.random().toString(36).slice(2, 5)}`
    spawnBurstStream(option.glyph, option.badge, option.badgeClass, localId)
    void api.sendChatBurst(backendId, option.burstToken, option.label, localId).catch(() => {
      // Local floating animation already played; silently ignore transient burst drops.
    })
  }

  async function handleReact(messageId: string, key: ChatReactionKey) {
    if (!isAuthenticated || !user) {
      setReactHint('Sign in to react to messages.')
      return
    }
    setReactHint(null)
    setPickerMessageId(null)

    const previousData = queryClient.getQueryData<{ messages: ChatMessage[] }>(['chat', backendId])
    queryClient.setQueryData<{ messages: ChatMessage[] }>(['chat', backendId], (previous) => {
      if (!previous) return previous
      return {
        messages: previous.messages.map((message) =>
          message.id === messageId
            ? { ...message, reactions: toggleLocalReaction(message.reactions, key, user.id) }
            : message,
        ),
      }
    })

    try {
      const response = await api.toggleReaction(backendId, messageId, key)
      queryClient.setQueryData<{ messages: ChatMessage[] }>(['chat', backendId], (previous) => {
        if (!previous) return previous
        return {
          messages: previous.messages.map((message) =>
            message.id === response.messageId ? { ...message, reactions: response.reactions } : message,
          ),
        }
      })
    } catch (caught) {
      if (previousData) queryClient.setQueryData(['chat', backendId], previousData)
      setError(caught instanceof ApiError ? caught.message : 'Could not save reaction right now.')
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void sendPayload(text.trim(), true)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return
      event.preventDefault()
      void sendPayload(text.trim(), true)
    }
  }

  return (
    <div className="flex flex-col">
      <div className="relative">
        <div
          ref={listRef}
          className="h-[50vh] min-h-[300px] max-h-[520px] overflow-y-auto px-3.5 py-4 sm:px-5"
          role="log"
          aria-live="polite"
          aria-label="Chat messages"
          tabIndex={0}
        >
          {chats.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12 text-primary" aria-hidden="true">
                <MessagesSquare className="size-6" />
              </span>
              <p className="font-semibold">No messages yet</p>
              <p className="max-w-xs text-sm text-muted">
                Start the banter for this match and react with 🔥 👏 6 4!
              </p>
            </div>
          ) : (
            <ol className="space-y-4">
              {chats.map((message) => {
                const mine = message.userId === user?.id
                const reactions = message.reactions ?? []
                const pickerOpen = pickerMessageId === message.id
                return (
                  <li key={message.id} className={cn('flex items-start gap-2.5', mine && 'flex-row-reverse')}>
                    <span
                      className={cn(
                        'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold shadow-xs',
                        avatarTone(message.name),
                      )}
                      title={message.name}
                      aria-hidden="true"
                    >
                      {initials(message.name)}
                    </span>

                    <div className={cn('flex min-w-0 max-w-[82%] flex-col', mine ? 'items-end' : 'items-start')}>
                      <p className="mb-1 text-[11px] text-muted">
                        <span className="font-semibold text-foreground/90">{mine ? 'You' : message.name}</span> ·{' '}
                        {relativeTime(message.createdAt)}
                      </p>

                      <p
                        className={cn(
                          'inline-block max-w-full break-words rounded-2xl px-3.5 py-2 text-left text-sm leading-relaxed',
                          mine
                            ? 'rounded-tr-md bg-primary font-medium text-primary-foreground'
                            : 'rounded-tl-md border border-border/70 bg-surface-2 text-foreground',
                        )}
                      >
                        {message.text}
                      </p>

                      <div className={cn('mt-1.5 flex flex-wrap items-center gap-1.5', mine && 'justify-end')}>
                        {reactions.map((entry) => {
                          const option = REACTION_BY_KEY.get(entry.key)
                          if (!option) return null
                          const active = Boolean(user && entry.userIds.includes(user.id))
                          return (
                            <button
                              key={entry.key}
                              type="button"
                              aria-label={`${option.label}: ${entry.count}`}
                              aria-pressed={active}
                              onClick={() => void handleReact(message.id, entry.key)}
                              className={cn(
                                'inline-flex min-h-7 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold tabular-nums transition-colors',
                                active
                                  ? 'border-primary bg-primary/15 text-primary'
                                  : 'border-border bg-surface text-foreground hover:border-primary/50',
                              )}
                            >
                              <ReactionGlyph option={option} size="xs" />
                              <span>{entry.count}</span>
                            </button>
                          )
                        })}

                        <button
                          type="button"
                          aria-label={`React to message from ${mine ? 'you' : message.name}`}
                          aria-expanded={pickerOpen}
                          onClick={() => setPickerMessageId(pickerOpen ? null : message.id)}
                          className={cn(
                            'inline-flex size-7 items-center justify-center rounded-full border border-border bg-surface text-muted transition-colors hover:border-primary hover:text-primary',
                            pickerOpen && 'border-primary text-primary',
                          )}
                        >
                          <SmilePlus className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      {pickerOpen ? (
                        <div
                          className={cn(
                            'mt-1.5 flex flex-wrap items-center gap-1 rounded-2xl border border-border bg-surface p-1.5 shadow-lg',
                            mine ? 'justify-end' : 'justify-start',
                          )}
                          role="group"
                          aria-label="Choose reaction"
                        >
                          {REACTION_OPTIONS.map((option) => (
                            <button
                              key={option.key}
                              type="button"
                              aria-label={option.label}
                              title={option.label}
                              onClick={() => void handleReact(message.id, option.key)}
                              className="flex size-9 items-center justify-center rounded-xl transition-colors hover:bg-surface-2 active:scale-95"
                            >
                              <ReactionGlyph option={option} />
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </div>

        {/* JioHotstar-style floating live reaction stream */}
        {bursts.length > 0 ? (
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            {bursts.map((burst) => (
              <span
                key={burst.id}
                className="hotstar-float absolute bottom-2 select-none"
                style={
                  {
                    right: `${burst.rightPct}%`,
                    '--drift-x': `${burst.driftX.toFixed(1)}px`,
                    '--drift-end-x': `${burst.driftEndX.toFixed(1)}px`,
                    animationDelay: `${burst.delayMs}ms`,
                    fontSize: `${(burst.scale * 2.1).toFixed(2)}rem`,
                  } as CSSProperties
                }
              >
                {burst.badge ? (
                  <span
                    className={cn(
                      'inline-flex size-10 items-center justify-center rounded-full font-display text-lg font-extrabold leading-none shadow-md',
                      burst.badgeClass,
                    )}
                    style={{ transform: `scale(${burst.scale})` }}
                  >
                    {burst.glyph}
                  </span>
                ) : (
                  <span className="leading-none drop-shadow-md">{burst.glyph}</span>
                )}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="relative border-t border-border/80 p-3.5 sm:p-4">
        {/* Quick Emoji Bar popping directly over the text input */}
        {emojiBarOpen ? (
          <div
            role="toolbar"
            aria-label="Live reaction emojis"
            className="mb-2.5 flex items-center gap-1 overflow-x-auto rounded-2xl border border-primary/40 bg-surface p-1.5 shadow-lg [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {QUICK_EMOJI_BAR.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-label={`React with ${option.label}`}
                title={option.label}
                onClick={() => handleQuickEmoji(option)}
                className="flex size-10 shrink-0 items-center justify-center rounded-xl transition-all hover:bg-primary/12 active:scale-90"
              >
                <ReactionGlyph option={option} />
              </button>
            ))}
            <button
              type="button"
              onClick={() => setEmojiBarOpen(false)}
              aria-label="Close emoji bar"
              className="ml-auto flex size-9 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {reactHint ? (
          <p className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-primary/35 bg-primary/8 px-3 py-2 text-xs text-foreground">
            <span>{reactHint}</span>
            <Link
              to={`/login?next=${encodeURIComponent(loginNext ?? `/matches/${matchId}/chat`)}`}
              className="shrink-0 font-bold text-primary hover:underline"
            >
              Sign in
            </Link>
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="mb-3 flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}

        {isAuthenticated ? (
          <form onSubmit={handleSubmit} className="space-y-2">
            <label htmlFor="provider-chat-message" className="sr-only">
              Write a chat message
            </label>
            <Textarea
              id="provider-chat-message"
              rows={2}
              maxLength={MAX_LENGTH}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Say something about the match..."
              disabled={sending}
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEmojiBarOpen((open) => !open)}
                  aria-expanded={emojiBarOpen}
                  aria-label="Open quick emoji reaction bar"
                  className={cn(
                    'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors',
                    emojiBarOpen
                      ? 'border-primary bg-primary/12 text-primary'
                      : 'border-border bg-surface-2/70 text-foreground hover:border-primary hover:text-primary',
                  )}
                >
                  <Smile className="size-4" aria-hidden="true" />
                  <span>Emojis</span>
                </button>
                <span className={cn('text-xs tabular-nums', text.length > 240 ? 'text-accent' : 'text-muted')}>
                  {text.length}/{MAX_LENGTH}
                </span>
              </div>
              <Button type="submit" loading={sending} disabled={!text.trim()} size="sm">
                <Send className="size-4" aria-hidden="true" />
                Send
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEmojiBarOpen((open) => !open)}
                aria-expanded={emojiBarOpen}
                aria-label="Open quick emoji reaction bar"
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors',
                  emojiBarOpen
                    ? 'border-primary bg-primary/12 text-primary'
                    : 'border-border bg-surface-2/70 text-foreground hover:border-primary hover:text-primary',
                )}
              >
                <Smile className="size-4" aria-hidden="true" />
                <span>React</span>
              </button>
              <p className="text-xs text-muted">Log in to chat.</p>
            </div>
            <Link
              to={`/login?next=${encodeURIComponent(loginNext ?? `/matches/${matchId}/chat`)}`}
              className={buttonStyles('primary', 'sm')}
            >
              Log in to chat
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}
