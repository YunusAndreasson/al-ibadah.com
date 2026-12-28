import { useEffect, useMemo, useState } from 'preact/hooks'
import { normalizeArabic } from './normalize-arabic'

interface SearchItem {
  path: string
  title: string
  category?: string
  author?: string
  arabicTerm?: string
}

interface SearchResponse {
  results?: { path: string; snippet: string }[]
  answer?: {
    path: string
    question?: string
    paragraphs: string[]
    truncated: boolean
  } | null
}

async function loadIndex() {
  const response = await fetch('/search-index.json')
  if (!response.ok) throw new Error('Search index unavailable')
  const items: SearchItem[] = await response.json()
  return new Map(
    items.map((item) => [
      item.path,
      {
        item,
        title: normalizeArabic(item.title),
        term: normalizeArabic(item.arabicTerm ?? ''),
      },
    ])
  )
}

let pending: ReturnType<typeof loadIndex> | undefined

export function useSearch(query: string, dialog = false) {
  const q = query.trim()
  const enabled = dialog || !!q
  const [index, setIndex] = useState<Awaited<ReturnType<typeof loadIndex>>>()
  const [indexFailed, setIndexFailed] = useState(false)
  const [response, setResponse] = useState<{ query: string; data: SearchResponse | null }>()

  useEffect(() => {
    if (!enabled || index) return
    setIndexFailed(false)
    pending ??= loadIndex()
    pending.then(setIndex).catch(() => {
      pending = undefined
      setIndexFailed(true)
    })
  }, [enabled, index])

  // Local results stay available while the passage search loads or fails.
  useEffect(() => {
    setResponse(undefined)
    if (q.length < 2) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal })
        const data = r.ok ? await r.json() : null
        if (!signal.aborted) setResponse({ query: q, data })
      } catch {
        if (!signal.aborted) setResponse({ query: q, data: null })
      }
    }, 220)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [q])

  return useMemo(() => {
    const data = response?.query === q ? response.data : undefined
    const status = q.length < 2 ? 'idle' : data === undefined ? 'loading' : data ? 'done' : 'error'
    const meta = (path: string): SearchItem =>
      index?.get(path)?.item ?? {
        path,
        title: (path.split('/').pop() || path).replace(/-/g, ' '),
      }
    const answer = !dialog && data?.answer ? { ...meta(data.answer.path), ...data.answer } : null
    const seen = new Set(answer ? [answer.path] : [])
    const results = (data?.results ?? []).flatMap((result) => {
      if (seen.has(result.path)) return []
      seen.add(result.path)
      return [{ ...meta(result.path), ...result }]
    })
    const key = normalizeArabic(q)
    const titles: SearchItem[] = []
    const terms: SearchItem[] = []
    if (key && index) {
      for (const { item, title, term } of index.values()) {
        if (seen.has(item.path)) continue
        if (title.includes(key)) titles.push(item)
        else if (term.includes(key)) terms.push(item)
        if (titles.length === 10) break
      }
    }
    const matches = [...titles, ...terms].slice(0, 10)
    return { answer, results, matches, status, count: index?.size, indexFailed }
  }, [index, response, q, dialog, indexFailed])
}
