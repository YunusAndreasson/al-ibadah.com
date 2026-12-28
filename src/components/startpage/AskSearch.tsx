import type { ComponentChildren } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { SearchIcon, SpinnerIcon } from '~/components/ui/icons'
import { SearchResult } from '~/components/ui/SearchResult'
import { pagePath } from '~/lib/page-path'
import { useSearch } from '~/lib/use-search'

interface AskSearchProps {
  /** The curated homepage sections, shown when the user is not searching. */
  children?: ComponentChildren
}

// Natural-language prompts that showcase what semantic search can do here.
const EXAMPLES = [
  'Vad bryter fastan?',
  'Hur gör man tayammum?',
  'Får man be sittande om man är sjuk?',
  'Glömska under bönen',
]

function navigateTo(target: string) {
  const path = pagePath(target)
  import('astro:transitions/client')
    .then(({ navigate }) => navigate(path))
    .catch(() => {
      window.location.href = path
    })
}

function XIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}

export function AskSearch({ children }: AskSearchProps) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const { answer, results, matches, status, count, indexFailed } = useSearch(query)
  const trimmed = query.trim()
  const hasQuery = trimmed.length > 0

  function pickExample(example: string) {
    setQuery(example)
    inputRef.current?.focus()
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.isComposing) return
    if (e.key === 'Enter') {
      // Open the featured answer if present, otherwise the top supporting result.
      const target = answer?.path ?? results[0]?.path ?? matches[0]?.path
      if (target) {
        e.preventDefault()
        navigateTo(target)
      }
    } else if (e.key === 'Escape' && query) {
      e.preventDefault()
      setQuery('')
    }
  }

  const total = results.length + matches.length + Number(!!answer)
  const statusMessage = status === 'loading' || !count ? '' : hasQuery ? `${total} träffar.` : ''

  return (
    <div>
      <search className="home-search mb-9">
        <label className="section-label block mb-2" htmlFor="ask">
          Sök eller fråga med egna ord
        </label>
        {/* Live region: announces loading / result counts to assistive tech. */}
        <p className="sr-only" role="status" aria-live="polite">
          {statusMessage}
        </p>

        <div className="field-shell search-input flex items-center gap-3">
          {status === 'loading' ? (
            <SpinnerIcon size={20} className="shrink-0 text-muted-foreground animate-spin" />
          ) : (
            <SearchIcon size={20} className="shrink-0 text-muted-foreground" />
          )}
          <input
            id="ask"
            ref={inputRef}
            type="search"
            value={query}
            onInput={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={onKeyDown}
            placeholder="Sök på ett ämne eller ställ en fråga…"
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="search"
            spellcheck={false}
            className="field-input min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                inputRef.current?.focus()
              }}
              aria-label="Rensa sökningen"
              className="shrink-0 rounded-md p-3 -my-3 -mr-3 text-muted-foreground hover-bg press-scale"
            >
              <XIcon />
            </button>
          )}
        </div>

        {!hasQuery && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => pickExample(example)}
                className="rounded-full border border-border px-3 py-1.5 text-[0.8125rem] leading-normal text-muted-foreground hover-bg press-scale transition-colors"
              >
                {example}
              </button>
            ))}
          </div>
        )}

        {hasQuery && (
          <div className="mt-6" aria-busy={status === 'loading'}>
            {answer && (
              <article className="answer-preview">
                <h2 className="section-label mb-3">Ur texten</h2>
                <a href={pagePath(answer.path)} className="entry-title">
                  {answer.title}
                </a>
                <p className="byline">
                  {[answer.category, answer.author].filter(Boolean).join(' · ')}
                </p>
                {answer.question && (
                  <p className="mt-1 line-clamp-2 text-sm italic text-subtle-foreground">
                    Frågan: ”{answer.question}”
                  </p>
                )}
                {/* The extract is rendered in the reading serif with a quote rule
                    so it reads as the published text itself, not UI copy. */}
                <blockquote className="mt-3 space-y-3 border-l-2 border-border pl-4 font-serif text-[1.0625rem] leading-[1.7] text-foreground">
                  {answer.paragraphs.map((p) => (
                    <p key={p} className="text-pretty">
                      {p}
                    </p>
                  ))}
                  {answer.truncated && (
                    <p className="text-muted-foreground" aria-hidden="true">
                      …
                    </p>
                  )}
                </blockquote>
                <p className="byline">Ordagrant utdrag ur ett publicerat utlåtande, valt med AI.</p>
                <a className="topic-return" href={pagePath(answer.path)}>
                  Läs hela utlåtandet →
                </a>
              </article>
            )}
            {[
              { label: 'Utdrag ur utlåtanden', items: results },
              { label: 'Titlar och termer', items: matches },
            ].map(
              ({ label, items }) =>
                items.length > 0 && (
                  <section key={label} className="mt-8">
                    <h2 className="section-label mb-3">{label}</h2>
                    {items.map((item) => (
                      <a key={item.path} href={pagePath(item.path)} className="reading-row">
                        <SearchResult item={item} query={trimmed} />
                      </a>
                    ))}
                  </section>
                )
            )}
            {indexFailed && (
              <p className="byline" role="status">
                Titelsökningen är inte tillgänglig just nu.
              </p>
            )}
            {count !== undefined && (status === 'done' || status === 'idle') && !total && (
              <p>Inga träffar för ”{trimmed}”. Prova andra ord.</p>
            )}
            {status === 'error' && (
              <p className="byline" role="status">
                Sökning i hela texten är inte tillgänglig just nu.
              </p>
            )}
          </div>
        )}
      </search>

      <div hidden={hasQuery}>{children}</div>
    </div>
  )
}
