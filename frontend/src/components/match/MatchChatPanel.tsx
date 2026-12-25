import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MessagesSquare, Send, TriangleAlert } from 'lucide-react'
import { ApiError, api } from '../../lib/api'
import { avatarTone, cn, initials, relativeTime } from '../../lib/utils'
import { useAuth } from '../../store/auth'
import { Button, buttonStyles } from '../ui/Button'
import { Textarea } from '../ui/Input'

const MAX_LENGTH = 280

/** Fan chat scoped to one match (provider match centre tab). Polls the room while visible. */
export function MatchChatPanel({ matchId, loginNext }: { matchId: string; loginNext?: string }) {
  const { user, isAuthenticated } = useAuth()
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const { data } = useQuery({
    queryKey: ['chat', matchId],
    queryFn: () => api.chatHistory(matchId),
    refetchInterval: 4000,
  })
  const chats = data?.messages ?? []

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
      await api.sendChat(matchId, value)
      setText('')
      await queryClient.invalidateQueries({ queryKey: ['chat', matchId] })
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
    <div className="flex flex-col">
      <div
        ref={listRef}
        className="h-[360px] overflow-y-auto px-4 py-4 sm:px-5"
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
            <p className="max-w-xs text-sm text-muted">Start the conversation about this match.</p>
          </div>
        ) : (
          <ol className="space-y-3.5">
            {chats.map((message) => {
              const mine = message.userId === user?.id
              return (
                <li key={message.id} className={cn('flex items-end gap-2.5', mine && 'flex-row-reverse')}>
                  <span
                    className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', avatarTone(message.name))}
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
                        mine ? 'rounded-br-md bg-primary text-primary-foreground' : 'rounded-bl-md bg-surface-2 text-foreground',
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
            <div className="flex items-center justify-between gap-3">
              <span className={cn('text-xs tabular-nums', text.length > 240 ? 'text-accent' : 'text-muted')}>
                {text.length}/{MAX_LENGTH} · Enter sends, Shift+Enter adds a line
              </span>
              <Button type="submit" loading={sending} disabled={!text.trim()} size="sm">
                <Send className="size-4" aria-hidden="true" />
                Send
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">Log in to send messages in the fan chat.</p>
            <Link
              to={`/login?next=${encodeURIComponent(loginNext ?? `/matches/${matchId}`)}`}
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
