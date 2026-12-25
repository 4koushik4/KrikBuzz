import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { MessagesSquare, Send, ShieldCheck, TriangleAlert } from 'lucide-react'
import { Badge } from '../components/ui/Badge'
import { Button, buttonStyles } from '../components/ui/Button'
import { Textarea } from '../components/ui/Input'
import { useTitle } from '../hooks/useTitle'
import { ApiError, api } from '../lib/api'
import { avatarTone, cn, initials, relativeTime } from '../lib/utils'
import { useAuth } from '../store/auth'
import { useLiveStore } from '../store/live'

const MAX_LENGTH = 280

export function ChatPage() {
  useTitle('Fan chat')
  const chats = useLiveStore((state) => state.chats)
  const status = useLiveStore((state) => state.status)
  const { user, isAuthenticated } = useAuth()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = listRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [chats.length])

  async function send() {
    const value = text.trim()
    if (!value || sending || !isAuthenticated) return
    setSending(true)
    setError(null)
    try {
      const response = await api.sendChat('demo', value)
      useLiveStore.getState().addChat(response.message)
      setText('')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Your message could not be sent. Please try again.')
    } finally {
      setSending(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void send()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      // Enter confirms CJK IME composition instead of submitting.
      if (event.nativeEvent.isComposing || event.keyCode === 229) return
      event.preventDefault()
      void send()
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-primary">The terrace</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight sm:text-5xl">
            Fan chat
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted text-pretty">
            Live banter with every fan watching. Messages are moderated for abuse before they reach the room, and you
            can post up to 5 messages every 10 seconds.
          </p>
        </div>
        <Badge tone="outline" className="tabular-nums">
          <MessagesSquare className="size-3" aria-hidden="true" />
          {chats.length} {chats.length === 1 ? 'message' : 'messages'}
        </Badge>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="panel flex flex-col overflow-hidden" aria-label="Fan chat room">
          <div
            ref={listRef}
            className="h-[54vh] min-h-[320px] overflow-y-auto px-4 py-4 sm:px-5"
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
                <p className="max-w-xs text-sm text-muted">Kick off the banter - say hello or predict a big over.</p>
              </div>
            ) : (
              <ol className="space-y-3.5">
                {chats.map((message) => {
                  const mine = message.userId === user?.id
                  return (
                    <li key={message.id} className={cn('flex items-end gap-2.5', mine && 'flex-row-reverse')}>
                      <span
                        className={cn(
                          'flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                          avatarTone(message.name),
                        )}
                        aria-hidden="true"
                      >
                        {initials(message.name)}
                      </span>
                      <div className={cn('max-w-[82%]', mine && 'text-right')}>
                        <p className="mb-1 text-[11px] text-muted">
                          <span className="font-semibold text-foreground/85">{mine ? 'You' : message.name}</span> ·{' '}
                          {relativeTime(message.createdAt)}
                        </p>
                        <p
                          className={cn(
                            'inline-block break-words rounded-2xl px-3.5 py-2 text-left text-sm leading-relaxed',
                            mine
                              ? 'rounded-br-md bg-primary text-primary-foreground'
                              : 'rounded-bl-md bg-surface-2 text-foreground',
                          )}
                        >
                          {message.text}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>

          <div className="border-t border-border/80 p-3.5 sm:p-4">
            {error ? (
              <p role="alert" className="mb-3 flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </p>
            ) : null}

            {isAuthenticated ? (
              <form onSubmit={handleSubmit} className="space-y-2">
                <label htmlFor="chat-message" className="sr-only">
                  Write a chat message
                </label>
                <Textarea
                  id="chat-message"
                  rows={2}
                  maxLength={MAX_LENGTH}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={status === 'offline' ? 'You are offline - messages need a connection.' : 'Say something about the match...'}
                  disabled={sending || status === 'offline'}
                />
                <div className="flex items-center justify-between gap-3">
                  <span className={cn('text-xs tabular-nums', text.length > 240 ? 'text-accent' : 'text-muted')}>
                    {text.length}/{MAX_LENGTH} · Enter sends, Shift+Enter adds a line
                  </span>
                  <Button type="submit" loading={sending} disabled={!text.trim() || status === 'offline'} size="sm">
                    <Send className="size-4" aria-hidden="true" />
                    Send
                  </Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted">
                  {user ? 'Log in to join the chat.' : 'Log in to send messages in the fan chat.'}
                </p>
                <Link to={`/login?next=${encodeURIComponent('/chat')}`} className={buttonStyles('primary', 'sm')}>
                  Log in to chat
                </Link>
              </div>
            )}
          </div>
        </section>

        <aside className="space-y-5">
          <section className="panel p-5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/12 text-primary" aria-hidden="true">
              <ShieldCheck className="size-4.5" />
            </span>
            <h2 className="mt-3 font-display text-2xl font-bold uppercase tracking-wide">Room rules</h2>
            <ul className="mt-2.5 space-y-2 text-sm text-muted">
              <li>Abuse, hate speech, threats and links are blocked automatically.</li>
              <li>Moderation runs on every message before it is stored or shown.</li>
              <li>Rate limit: 5 messages per 10 seconds per fan.</li>
              <li>Playful cricket banter and strong opinions are welcome.</li>
            </ul>
          </section>
          <section className="panel p-5">
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Fan name</h2>
            <p className="mt-2 text-sm text-muted">
              You appear as <span className="font-semibold text-foreground">{user?.name ?? 'a guest'}</span>. Your name
              comes from your account, so nobody can impersonate another fan.
            </p>
          </section>
        </aside>
      </div>
    </div>
  )
}
