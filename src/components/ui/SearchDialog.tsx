import { useEffect, useRef, useState } from 'preact/hooks'
import { pagePath } from '~/lib/page-path'
import { useSearch } from '~/lib/use-search'
import { SearchIcon, SpinnerIcon } from './icons'
import { SearchResult } from './SearchResult'

interface SearchDialogProps {
  open: boolean
  onClose: () => void
}

export function SearchDialog({ open, onClose }: SearchDialogProps) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string>()
  const dialog = useRef<HTMLDialogElement>(null)
  const { results, matches, count, status, indexFailed } = useSearch(query, true)
  const items = [...results, ...matches]
  const current = Math.max(
    0,
    items.findIndex((item) => item.path === selected)
  )

  useEffect(() => {
    const modal = dialog.current
    if (!open || !modal) return
    modal.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      modal.close()
      document.body.style.overflow = ''
    }
  }, [open])

  function navigateTo(target: string) {
    const path = pagePath(target)
    onClose()
    import('astro:transitions/client')
      .then(({ navigate }) => navigate(path))
      .catch(() => {
        window.location.href = path
      })
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.isComposing || !items.length) return
    if (e.key === 'Enter') {
      e.preventDefault()
      navigateTo(items[current].path)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = Math.max(
        0,
        Math.min(items.length - 1, current + (e.key === 'ArrowDown' ? 1 : -1))
      )
      setSelected(items[next].path)
      document.getElementById(`match-${next}`)?.scrollIntoView({ block: 'nearest' })
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Sök"
      className="search-dialog"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) onClose()
      }}
    >
      <div>
        <div className="flex items-center gap-3 px-4 py-2">
          {status === 'loading' ? (
            <SpinnerIcon size={18} className="animate-spin" />
          ) : (
            <SearchIcon size={18} />
          )}
          <input
            type="text"
            role="combobox"
            value={query}
            aria-expanded={!!items.length}
            aria-label="Sök i utlåtanden"
            aria-autocomplete="list"
            aria-controls="search-results"
            aria-activedescendant={items.length ? `match-${current}` : undefined}
            className="min-w-0 flex-1 text-base py-2"
            placeholder="Sök eller ställ en fråga…"
            onInput={(e) => {
              setQuery(e.currentTarget.value)
              setSelected(undefined)
              document.getElementById('search-results')?.scrollTo(0, 0)
            }}
            onKeyDown={handleKeyDown}
          />
          <button type="button" className="nav-link text-sm min-h-11" onClick={onClose}>
            Stäng
          </button>
        </div>
        <p
          role="status"
          className={items.length && status !== 'error' ? 'sr-only' : 'byline px-4 pb-4'}
        >
          {!query.trim()
            ? count
              ? `Sök bland ${count} artiklar`
              : 'Sök efter ord eller frågor'
            : status === 'error'
              ? 'Sökning i hela texten är inte tillgänglig just nu.'
              : indexFailed && !items.length
                ? 'Titelsökningen är inte tillgänglig just nu.'
                : status === 'loading' || count === undefined
                  ? ''
                  : items.length
                    ? `${items.length} träffar`
                    : 'Inga träffar'}
        </p>
        <div id="search-results" role="listbox" aria-label="Sökresultat">
          {[
            { label: 'Utdrag ur utlåtanden', rows: results, offset: 0 },
            { label: 'Titlar och termer', rows: matches, offset: results.length },
          ].map(
            ({ label, rows, offset }) =>
              rows.length > 0 && (
                <fieldset key={label} aria-label={label}>
                  <p className="section-label px-4 py-3">{label}</p>
                  {rows.map((item, i) => (
                    <div
                      key={item.path}
                      role="option"
                      id={`match-${offset + i}`}
                      aria-selected={current === offset + i}
                      onClick={() => navigateTo(item.path)}
                    >
                      <SearchResult item={item} query={query.trim()} />
                    </div>
                  ))}
                </fieldset>
              )
          )}
        </div>
      </div>
    </dialog>
  )
}
