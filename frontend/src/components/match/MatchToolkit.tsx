import { Link } from 'react-router-dom'
import { ArrowRight, Bot, MessagesSquare, Sparkles, Target, Trophy, type LucideIcon } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Badge } from '../ui/Badge'

export type MatchFeatureSlug = 'commentary' | 'predictions' | 'leaderboard' | 'chat' | 'ask' | 'points'

export interface MatchFeature {
  slug: MatchFeatureSlug
  title: string
  copy: string
  overview?: string
  icon: LucideIcon
  cta: string
  demoOnly?: boolean
  accent?: boolean
}

export const MATCH_FEATURES: readonly MatchFeature[] = [
  {
    slug: 'commentary',
    title: 'AI commentary',
    copy: 'One sharp line for every delivery, generated asynchronously and grounded in the ball that was actually bowled.',
    overview:
      'Experience the thrill of every delivery with intelligent AI-powered cricket commentary. Get engaging, context-aware insights covering boundaries, wickets, partnerships, bowling spells, and crucial match moments. Every commentary line is generated from actual match events, bringing the excitement of live cricket directly to your screen.',
    icon: Sparkles,
    cta: 'Open commentary',
  },
  {
    slug: 'predictions',
    title: 'Over predictions',
    copy: 'Call the runs for the upcoming over - 0-5, 6-10 or 11+. Exact bucket earns 10 points, adjacent earns 3.',
    overview:
      'Think you can predict what happens next? Challenge your cricket instincts by predicting the total runs scored in the upcoming over. Choose between 0\u20135, 6\u201310, or 11+ runs and compete to make the most accurate prediction. Earn points for correct calls, improve your prediction record, and turn every over into an exciting new challenge.',
    icon: Target,
    cta: 'Open predictions',
  },
  {
    slug: 'leaderboard',
    title: 'Fan leaderboard',
    copy: 'Points update the moment an over is settled. See who is reading the game best, live.',
    overview:
      'Discover who truly understands the game! Compete with cricket enthusiasts, earn points through accurate over predictions, and watch your position change as matches progress. Your points are updated automatically whenever an over is completed and predictions are settled. Challenge other fans, maintain your winning streak, and fight your way to the number one position.',
    icon: Trophy,
    cta: 'See the standings',
  },
  {
    slug: 'chat',
    title: 'Fan chat',
    copy: 'Live, moderated cricket banter. Messages are checked for abuse before they ever reach the room.',
    overview:
      'Cricket brings millions of fans together, and now you can be part of the conversation. Join live match discussions, share your opinions, celebrate massive sixes, react to unexpected wickets, and debate important match moments with fellow supporters. With automated content moderation, conversations stay enjoyable and welcoming for everyone.',
    icon: MessagesSquare,
    cta: 'Join the room',
  },
  {
    slug: 'ask',
    title: 'Ask Krikbuzz AI',
    copy: 'Ask about the score, top scorer, last over or required rate. Answers are built only from live match data.',
    overview:
      'Meet your intelligent cricket companion, ready to answer your questions about ongoing matches. Ask about current scores, leading batsmen, bowling figures, wickets, previous overs, required run rates, and overall match situations. Get quick, context-aware answers powered by available live match data, so you never miss the important details of the game.',
    icon: Bot,
    cta: 'Ask a question',
  },
  {
    slug: 'points',
    title: 'How points work',
    copy: 'Predict the runs in the next over before it starts. Every completed over is settled against the stored deliveries - never against estimates.',
    icon: Trophy,
    cta: 'Read the rules',
    accent: true,
  },
]

export function isMatchFeatureSlug(value: string | undefined): value is MatchFeatureSlug {
  return MATCH_FEATURES.some((feature) => feature.slug === value)
}

export function matchFeaturePath(matchId: string, feature: MatchFeatureSlug): string {
  return `/matches/${encodeURIComponent(matchId)}/${feature}`
}

export function MatchToolkit({
  matchId,
  kind,
  className,
}: {
  matchId: string
  kind: 'demo' | 'provider'
  className?: string
}) {
  const matchLabel = kind === 'demo' ? 'the demo match' : 'this match'

  return (
    <section className={cn('space-y-4', className)} aria-label="Match options for this match">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-primary">
            Match options · {kind === 'demo' ? 'Demo match' : 'This match only'}
          </p>
          <h2 className="mt-1 font-display text-3xl font-extrabold uppercase leading-none tracking-tight sm:text-4xl">
            Built for the whole innings
          </h2>
        </div>
        <p className="max-w-sm text-xs leading-relaxed text-muted">
          Every card opens a separate page for {matchLabel}. Nothing here is shared with another fixture.
        </p>
      </div>

      <div className="grid gap-3.5 sm:grid-cols-2 md:grid-cols-3">
        {MATCH_FEATURES.map((feature) => {
          const Icon = feature.icon
          const unavailable = Boolean(feature.demoOnly) && kind === 'provider'
          return (
            <Link
              key={feature.slug}
              to={matchFeaturePath(matchId, feature.slug)}
              className="panel group flex flex-col gap-2.5 p-4 transition-colors hover:border-primary/45 focus-visible:border-primary"
              aria-label={`${feature.title} for ${matchLabel}`}
            >
              <div className="flex items-start justify-between gap-2">
                <span
                  className={cn(
                    'flex size-9 items-center justify-center rounded-xl',
                    feature.accent ? 'bg-accent/12 text-accent' : 'bg-primary/12 text-primary',
                  )}
                  aria-hidden="true"
                >
                  <Icon className="size-[18px]" />
                </span>
                {unavailable ? <Badge tone="outline">Demo only</Badge> : null}
              </div>
              <h3 className="font-display text-xl font-bold uppercase leading-none tracking-wide">{feature.title}</h3>
              <p className="text-xs leading-relaxed text-muted text-pretty">{feature.copy}</p>
              <span className="mt-auto inline-flex items-center gap-1.5 pt-1 text-xs font-semibold text-primary">
                {feature.cta}
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

export function MatchFeatureTabs({ matchId, active }: { matchId: string; active?: MatchFeatureSlug }) {
  return (
    <nav
      aria-label="Match options"
      className="flex flex-nowrap gap-1 overflow-x-auto rounded-xl border border-border bg-surface-2/80 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {MATCH_FEATURES.map((feature) => {
        const Icon = feature.icon
        const current = feature.slug === active
        return (
          <Link
            key={feature.slug}
            to={matchFeaturePath(matchId, feature.slug)}
            aria-current={current ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-all sm:min-h-9',
              current ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted hover:bg-surface hover:text-foreground',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {feature.title}
          </Link>
        )
      })}
    </nav>
  )
}
