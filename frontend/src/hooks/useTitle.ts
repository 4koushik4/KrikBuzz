import { useEffect } from 'react'

export function useTitle(title: string) {
  useEffect(() => {
    const previous = document.title
    document.title = `${title} · Krikbuzz Live`
    return () => {
      document.title = previous
    }
  }, [title])
}
