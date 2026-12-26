import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

type Tone = 'default' | 'primary' | 'accent' | 'danger' | 'outline'

const TONES: Record<Tone, string> = {
  default: 'bg-surface-2 text-muted',
  primary: 'bg-primary/18 text-primary',
  accent: 'bg-accent/12 text-accent',
  danger: 'bg-danger/10 text-danger',
  outline: 'border border-border bg-surface text-muted',
}

export function Badge({ tone = 'default', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
