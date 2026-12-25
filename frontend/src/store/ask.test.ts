import { beforeEach, describe, expect, it } from 'vitest'
import { useAskHistoryStore } from './ask'

describe('ask history store', () => {
  beforeEach(() => {
    useAskHistoryStore.setState({ histories: {} })
  })

  it('keeps conversations isolated per match scope', () => {
    const store = useAskHistoryStore.getState()
    store.append('match:cb-1', { id: 'm1', role: 'user', text: 'Who is at the crease?' })
    store.append('match:cb-1', { id: 'm2', role: 'assistant', text: 'Ravinder Kumar is batting.' })
    store.append('match:cb-2', { id: 'm3', role: 'user', text: 'What is the target?' })

    const histories = useAskHistoryStore.getState().histories
    expect(histories['match:cb-1']?.map((message) => message.id)).toEqual(['m1', 'm2'])
    expect(histories['match:cb-2']?.map((message) => message.id)).toEqual(['m3'])
  })
})
