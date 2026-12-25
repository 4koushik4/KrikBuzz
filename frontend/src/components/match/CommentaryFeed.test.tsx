import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CommentaryFeed } from './CommentaryFeed'
import { makeBall } from '../../test/fixtures'

describe('CommentaryFeed', () => {
  it('explains the empty state before the first ball', () => {
    render(<CommentaryFeed balls={[]} />)
    expect(screen.getByText(/Commentary will appear here as soon as the first ball is bowled/)).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('labels AI and template commentary and shows a pending state while writing', () => {
    const balls = [
      makeBall({
        seq: 4,
        over: 2,
        ball: 4,
        batterRuns: 4,
        runs: 4,
        label: '4',
        commentary: 'Four! Arjun Rathore drills Siddharth Rao through cover.',
        commentarySource: 'ai',
      }),
      makeBall({
        seq: 3,
        over: 2,
        ball: 3,
        runs: 1,
        label: '1',
        commentary: 'Nudged away by Arjun Rathore for a single off Siddharth Rao.',
        commentarySource: 'fallback',
      }),
      makeBall({ seq: 2, over: 2, ball: 2, runs: 0, label: '0' }),
    ]
    render(<CommentaryFeed balls={balls} />)

    const list = screen.getByRole('list', { name: 'Ball-by-ball commentary' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(3)

    const aiItem = within(items[0])
    expect(aiItem.getByText('3.4')).toBeInTheDocument()
    expect(aiItem.getByText('AI')).toBeInTheDocument()
    expect(aiItem.getByText('Four! Arjun Rathore drills Siddharth Rao through cover.')).toBeInTheDocument()

    const liveItem = within(items[1])
    expect(liveItem.getByText('3.3')).toBeInTheDocument()
    expect(liveItem.getByText('Live')).toBeInTheDocument()
    expect(liveItem.getByText(/Nudged away by Arjun Rathore/)).toBeInTheDocument()

    const pendingItem = within(items[2])
    expect(pendingItem.getByText('writing...')).toBeInTheDocument()
    expect(pendingItem.getByText('Commentary incoming...')).toBeInTheDocument()
    expect(pendingItem.queryByText('AI')).not.toBeInTheDocument()
  })
})
