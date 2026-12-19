import { findNormalized } from '~/lib/normalize-arabic'

interface Props {
  item: { title: string; author?: string; category?: string; snippet?: string }
  query: string
}

export function SearchResult({ item, query }: Props) {
  const ranges = findNormalized(item.title, query)
  let from = 0
  const parts = ranges.flatMap(([start, end]) => {
    const prefix = item.title.slice(from, start)
    from = end
    return [prefix, <strong key={start}>{item.title.slice(start, end)}</strong>]
  })
  return (
    <span className="block min-w-0">
      <span className="entry-title">
        {parts}
        {item.title.slice(from)}
      </span>
      <span className="byline">{[item.category, item.author].filter(Boolean).join(' · ')}</span>
      {item.snippet && (
        <span className="mt-2 line-clamp-2 text-sm text-muted-foreground">{item.snippet}</span>
      )}
    </span>
  )
}
