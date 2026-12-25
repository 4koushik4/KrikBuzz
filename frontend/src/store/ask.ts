import { create } from 'zustand'
import type { AskResponse } from '../lib/types'

export interface AskMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  source?: AskResponse['source']
}

interface AskHistoryState {
  histories: Record<string, AskMessage[]>
  append: (scopeKey: string, message: AskMessage) => void
}

/** Per-match Ask Krikbuzz conversation history. Keyed strictly by match scope. */
export const useAskHistoryStore = create<AskHistoryState>((set) => ({
  histories: {},
  append: (scopeKey, message) =>
    set((state) => ({
      histories: {
        ...state.histories,
        [scopeKey]: [...(state.histories[scopeKey] ?? []), message].slice(-100),
      },
    })),
}))
