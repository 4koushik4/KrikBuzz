import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Bot, Database, Mic, MicOff, Send, Sparkles, UserRound } from 'lucide-react'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { useTitle } from '../hooks/useTitle'
import { ApiError, api } from '../lib/api'
import type { AskResponse } from '../lib/types'
import { cn } from '../lib/utils'

const DEFAULT_SUGGESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'What happened in the last over?',
  'How many sixes have been hit?',
  'Who took the last wicket?',
  'What is the required run rate?',
]

interface AskMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  source?: AskResponse['source']
}

interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((event: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null
  onend: (() => void) | null
  onerror: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function sourceLabel(source?: AskResponse['source']): string {
  if (source === 'database+ai') return 'Scorecard + AI'
  if (source === 'database') return 'Live scorecard'
  return 'Scorecard only'
}

function makeId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
}

export function AskPage() {
  useTitle('Ask Krikbuzz AI')
  const [messages, setMessages] = useState<AskMessage[]>([])
  const [input, setInput] = useState('')
  const [asking, setAsking] = useState(false)
  const [suggestions, setSuggestions] = useState(DEFAULT_SUGGESTIONS)
  const [listening, setListening] = useState(false)
  const [voiceSupported, setVoiceSupported] = useState(false)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const scope = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor }
    setVoiceSupported(Boolean(scope.SpeechRecognition || scope.webkitSpeechRecognition))
    return () => {
      try {
        recognitionRef.current?.stop()
      } catch {
        // noop
      }
    }
  }, [])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages.length, asking])

  async function ask(raw: string) {
    const question = raw.trim()
    if (!question || asking) return
    setMessages((current) => [...current, { id: makeId(), role: 'user', text: question }])
    setInput('')
    setAsking(true)
    try {
      const response = await api.ask('demo', question)
      setMessages((current) => [
        ...current,
        { id: makeId(), role: 'assistant', text: response.answer, source: response.source },
      ])
      if (Array.isArray(response.suggestions) && response.suggestions.length > 0) setSuggestions(response.suggestions)
    } catch (error) {
      const text =
        error instanceof ApiError
          ? error.message
          : 'The match assistant could not answer right now. Please try again in a moment.'
      setMessages((current) => [...current, { id: makeId(), role: 'assistant', text, source: 'fallback' }])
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
      // Safari fires keyCode 229 / isComposing while a CJK IME is confirming a candidate.
      if (event.nativeEvent.isComposing || event.keyCode === 229) return
      event.preventDefault()
      void ask(input)
    }
  }

  function toggleListening() {
    if (listening) {
      recognitionRef.current?.stop()
      setListening(false)
      return
    }
    const scope = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor }
    const Ctor = scope.SpeechRecognition || scope.webkitSpeechRecognition
    if (!Ctor) return
    const recognition = new Ctor()
    recognition.lang = 'en-IN'
    recognition.interimResults = false
    recognition.maxAlternatives = 1
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim()
      if (transcript) setInput((previous) => (previous ? `${previous} ${transcript}` : transcript))
    }
    recognition.onend = () => setListening(false)
    recognition.onerror = () => setListening(false)
    recognitionRef.current = recognition
    try {
      recognition.start()
      setListening(true)
    } catch {
      setListening(false)
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <p className="eyebrow text-primary">Grounded in live data</p>
        <h1 className="mt-1 font-display text-4xl font-extrabold uppercase leading-none tracking-tight sm:text-5xl">
          Ask Krikbuzz AI
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted text-pretty">
          Ask anything about the live match. Answers are built from the stored deliveries, scorecards and summaries -
          if the data does not contain it, the assistant says so.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section className="panel flex min-h-[520px] flex-col overflow-hidden" aria-label="Match assistant chat">
          <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-5" aria-live="polite">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 py-8 text-center">
                <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/12 text-primary" aria-hidden="true">
                  <Bot className="size-7" />
                </span>
                <h2 className="font-display text-3xl font-extrabold uppercase tracking-tight">What do you want to know?</h2>
                <p className="max-w-sm text-sm text-muted">
                  Try one of these, or ask your own question about the match.
                </p>
                <div className="mt-2 flex max-w-lg flex-wrap justify-center gap-2">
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
                    <span className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-surface-2 px-4 py-3" aria-label="Reading the scorecard">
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
              <label htmlFor="ask-input" className="sr-only">
                Ask a question about the live match
              </label>
              <Input
                id="ask-input"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="e.g. Who is the top scorer?"
                maxLength={300}
                autoComplete="off"
                className="min-w-0 flex-1"
              />
              {voiceSupported ? (
                <button
                  type="button"
                  onClick={toggleListening}
                  aria-label={listening ? 'Stop voice input' : 'Ask with your voice'}
                  aria-pressed={listening}
                  className={cn(
                    'flex size-11 shrink-0 items-center justify-center rounded-xl border transition-colors',
                    listening
                      ? 'border-accent bg-accent/15 text-accent'
                      : 'border-border bg-surface-2 text-muted hover:text-foreground',
                  )}
                >
                  {listening ? <MicOff className="size-5" aria-hidden="true" /> : <Mic className="size-5" aria-hidden="true" />}
                </button>
              ) : null}
              <Button type="submit" loading={asking} disabled={!input.trim()} className="shrink-0">
                <Send className="size-4" aria-hidden="true" />
                Ask
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-muted">
              Grounded answers only · {voiceSupported ? 'voice input available' : 'type your question'}
            </p>
          </form>
        </section>

        <aside className="space-y-5">
          {messages.length > 0 ? (
            <section className="panel p-5">
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide">Try asking</h2>
              <div className="mt-3 flex flex-col gap-2">
                {suggestions.slice(0, 6).map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => void ask(suggestion)}
                    className="rounded-xl border border-border bg-surface-2/50 px-3.5 py-2 text-left text-xs font-semibold text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          <section className="panel p-5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/12 text-primary" aria-hidden="true">
              <Database className="size-4.5" />
            </span>
            <h2 className="mt-3 font-display text-2xl font-bold uppercase tracking-wide">Why it&apos;s trustworthy</h2>
            <ul className="mt-2.5 space-y-2 text-sm text-muted">
              <li>Stats come from the same database that drives the scoreboard.</li>
              <li>When the language model answers, every number is checked against the match data before it is shown.</li>
              <li>Players who are not in this match are rejected, not guessed.</li>
              <li>
                <Badge tone="default" className="align-middle">Works with or without an LLM</Badge> - classic stats questions are
                answered straight from the scorecard.
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  )
}
