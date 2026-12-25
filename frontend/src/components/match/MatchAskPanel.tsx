import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Bot, Database, Send, Sparkles, UserRound } from 'lucide-react'
import { ApiError, api } from '../../lib/api'
import type { CricketMatchUI } from '../../lib/cricket-api'
import { answerLiveQuestionLocal } from '../../lib/live-ask'
import { compactLiveContext } from '../../lib/live-window'
import type { AskResponse } from '../../lib/types'
import { cn } from '../../lib/utils'
import { useAskHistoryStore, type AskMessage } from '../../store/ask'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'

const EMPTY_MESSAGES: AskMessage[] = []

function makeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
}

function sourceLabel(source?: AskResponse['source']): string {
  if (source === 'database+ai') return 'Stored match data + AI'
  if (source === 'database') return 'Stored match data'
  return 'Snapshot only'
}

interface MatchAskPanelProps {
  matchId: string
  suggestions: string[]
  intro?: string
  /** When set, conversation history is isolated per match scope (provider live matches). */
  scopeKey?: string
  /** Live match JSON for provider matches; sent to the backend ask endpoint as context. */
  liveContext?: CricketMatchUI | null
}

/** Compact Ask-the-Match chat for any match id (used inside the provider match centre). */
export function MatchAskPanel({
  matchId,
  suggestions: initialSuggestions,
  intro,
  scopeKey,
  liveContext,
}: MatchAskPanelProps) {
  const storedMessages = useAskHistoryStore((state) => (scopeKey ? (state.histories[scopeKey] ?? EMPTY_MESSAGES) : EMPTY_MESSAGES))
  const [localMessages, setLocalMessages] = useState<AskMessage[]>([])
  const messages = scopeKey ? storedMessages : localMessages
  const [input, setInput] = useState('')
  const [asking, setAsking] = useState(false)
  const [suggestions, setSuggestions] = useState(initialSuggestions)
  const endRef = useRef<HTMLDivElement>(null)

  const pushMessage = (message: AskMessage) => {
    if (scopeKey) useAskHistoryStore.getState().append(scopeKey, message)
    else setLocalMessages((current) => [...current, message])
  }

  useEffect(() => {
    setSuggestions(initialSuggestions)
    setInput('')
    setAsking(false)
  }, [matchId, scopeKey, initialSuggestions])

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
  }, [messages.length, asking])

  async function ask(raw: string) {
    const question = raw.trim()
    if (!question || asking) return
    pushMessage({ id: makeId(), role: 'user', text: question })
    setInput('')
    setAsking(true)
    try {
      const context = liveContext ? compactLiveContext(liveContext, matchId) : undefined
      const response = await api.ask(matchId, question, context)
      if (!response || typeof response.answer !== 'string') throw new Error('Empty answer')
      pushMessage({ id: makeId(), role: 'assistant', text: response.answer, source: response.source })
      if (Array.isArray(response.suggestions) && response.suggestions.length > 0) setSuggestions(response.suggestions)
    } catch (error) {
      const backendUnavailable =
        !(error instanceof ApiError) ||
        error.status === 0 ||
        error.status >= 500 ||
        error.code === 'NETWORK_ERROR' ||
        error.code === 'REQUEST_FAILED'
      if (liveContext && scopeKey && backendUnavailable) {
        // Backend/AI unreachable (e.g. frontend-only preview): answer from this match's live feed.
        const local = answerLiveQuestionLocal(question, liveContext)
        pushMessage({
          id: makeId(),
          role: 'assistant',
          text:
            local ??
            'The AI service is offline right now. Try one of the quick prompts, or ask again once the live service is connected.',
          source: 'fallback',
        })
      } else {
        const text =
          error instanceof ApiError ? error.message : 'The match assistant could not answer right now. Please try again.'
        pushMessage({ id: makeId(), role: 'assistant', text, source: 'fallback' })
      }
    } finally {
      setAsking(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void ask(input)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      // Enter confirms CJK IME composition instead of submitting.
      if (event.nativeEvent.isComposing || event.keyCode === 229) return
      event.preventDefault()
      void ask(input)
    }
  }

  return (
    <div className="flex flex-col">
      {intro ? <p className="border-b border-border/60 px-4 py-3 text-xs leading-relaxed text-muted sm:px-5">{intro}</p> : null}

      <div className="max-h-[440px] overflow-y-auto px-4 py-4 sm:px-5" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/12 text-primary" aria-hidden="true">
              <Bot className="size-6" />
            </span>
            <p className="font-semibold">Ask about this match</p>
            <div className="flex max-w-lg flex-wrap justify-center gap-2">
              {suggestions.slice(0, 6).map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => void ask(suggestion)}
                  className="rounded-full border border-border bg-surface-2/60 px-3.5 py-2 text-left text-xs font-semibold text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="space-y-4">
            {messages.map((message) => (
              <li key={message.id} className={cn('flex gap-2.5', message.role === 'user' && 'flex-row-reverse')}>
                <span
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-full',
                    message.role === 'assistant' ? 'bg-primary/15 text-primary' : 'bg-surface-2 text-muted',
                  )}
                  aria-hidden="true"
                >
                  {message.role === 'assistant' ? <Sparkles className="size-4" /> : <UserRound className="size-4" />}
                </span>
                <div className={cn('max-w-[85%]', message.role === 'user' && 'text-right')}>
                  <div
                    className={cn(
                      'inline-block whitespace-pre-line rounded-2xl px-4 py-2.5 text-left text-sm leading-relaxed',
                      message.role === 'user'
                        ? 'rounded-br-md bg-primary text-primary-foreground'
                        : 'rounded-bl-md bg-surface-2 text-foreground',
                    )}
                  >
                    {message.text}
                  </div>
                  {message.role === 'assistant' ? (
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                      <Database className="size-3" aria-hidden="true" />
                      {sourceLabel(message.source)}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
            {asking ? (
              <li className="flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-full bg-primary/15 text-primary" aria-hidden="true">
                  <Sparkles className="size-4" />
                </span>
                <span className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-surface-2 px-4 py-3" aria-label="Reading the snapshot">
                  <span className="size-1.5 animate-pulse-live rounded-full bg-primary" />
                  <span className="size-1.5 animate-pulse-live rounded-full bg-primary [animation-delay:200ms]" />
                  <span className="size-1.5 animate-pulse-live rounded-full bg-primary [animation-delay:400ms]" />
                </span>
              </li>
            ) : null}
          </ol>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={handleSubmit} className="border-t border-border/80 p-3.5 sm:p-4">
        <div className="flex items-center gap-2">
          <label htmlFor="match-ask-input" className="sr-only">
            Ask a question about this match
          </label>
          <Input
            id="match-ask-input"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="e.g. What is the target?"
            maxLength={300}
            autoComplete="off"
            className="min-w-0 flex-1"
          />
          <Button type="submit" loading={asking} disabled={!input.trim()} className="shrink-0">
            <Send className="size-4" aria-hidden="true" />
            Ask
          </Button>
        </div>
      </form>
    </div>
  )
}
