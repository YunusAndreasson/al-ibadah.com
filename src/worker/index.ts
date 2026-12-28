/**
 * The Worker in front of the built site (cloudflare.config.ts, `entrypoint`).
 *
 * Cloudflare answers a request for a built file by itself. This code runs for the paths in
 * `runWorkerFirst`, and for every address that isn't a file. Its jobs:
 *
 *  1. Legacy URLs. The pre-migration PHP site served ~20 years of indexed,
 *     back-linked articles at `/index.php?article=<id>` (and older
 *     `/admin/index.php?article=<id>`). The Astro rebuild changed every URL with
 *     no redirects, so those URLs 404ed and the site lost its rankings. We 301
 *     each known id to its current path via the generated map. Unknown ids get
 *     a real 404 (never a soft 404 to the homepage).
 *
 *  2. Removed duplicates. Some articles were published twice (the copy's slug ends
 *     in `-2`). The copies are gone; each old URL, and its `.md` twin, 301s to the
 *     article that was kept (src/data/duplicate-redirects.ts).
 *
 *  3. Search: `/api/search` (./search.ts).
 *
 *  4. Markdown for AI agents. Every content route has a static Markdown twin at
 *     `<path>.md` (src/lib/agent-markdown.ts). A request that prefers
 *     `Accept: text/markdown` gets that twin at the HTML URL (`/` → `/llms.txt`).
 *     This is content negotiation on the Accept header, never User-Agent
 *     sniffing, so humans and bots get the same text. Negotiable HTML responses
 *     carry `Vary: Accept`, and the `.md` files point back to their HTML page with
 *     a canonical Link header so search engines don't index them as duplicates.
 *
 *  5. Parts of the PDF (./ranges.ts), so that a broken download can go on.
 *
 * `www.al-ibadah.com` never gets here: a redirect rule on the Cloudflare zone sends it to
 * the bare domain (README, Deploy).
 *
 * `public/_headers` is applied to files, also when this code fetches them, but not to
 * answers built here. The Worker doesn't run under `astro dev`; test with `pnpm ship:dry`.
 */
import { duplicateRedirects } from '../data/duplicate-redirects'
import { legacyRedirects } from '../data/legacy-redirects'
import { withRanges } from './ranges'
import { type SearchEnv, search } from './search'

export interface Env extends SearchEnv {
  ASSETS: { fetch: (input: Request | URL | string) => Promise<Response> }
}

const APEX = 'https://al-ibadah.com'
const LEGACY_PATHS = new Set(['/index.php', '/admin/index.php'])
const DUPLICATES = new Map(duplicateRedirects.map(({ from, to }) => [from, to]))

/** The kept article for a removed duplicate's URL (with or without trailing slash, or `.md`). */
function duplicateTarget(path: string): string | undefined {
  if (path.endsWith('.md')) {
    const to = DUPLICATES.get(`${path.slice(0, -3)}/`)
    return to && `${to.slice(0, -1)}.md`
  }
  return DUPLICATES.get(path.endsWith('/') ? path : `${path}/`)
}

/** q-value the Accept header gives `type` (exact or `type/*` match; the catch-all is ignored). */
function acceptQ(accept: string, type: string): number {
  let q = 0
  for (const part of accept.split(',')) {
    const [range, ...params] = part.trim().toLowerCase().split(';')
    if (range !== type && range !== `${type.split('/')[0]}/*`) continue
    const qParam = params.find((p) => p.trim().startsWith('q='))
    q = Math.max(q, qParam ? Number.parseFloat(qParam.trim().slice(2)) || 0 : 1)
  }
  return q
}

/** True when the client asks for Markdown over HTML. Browsers never send text/markdown. */
function prefersMarkdown(request: Request): boolean {
  const accept = request.headers.get('Accept') ?? ''
  const md = acceptQ(accept, 'text/markdown')
  return md > 0 && md >= acceptQ(accept, 'text/html')
}

function withHeaders(response: Response, headers: Record<string, string>): Response {
  const out = new Response(response.body, response)
  for (const [name, value] of Object.entries(headers)) {
    // Vary and Link accumulate: _headers already sets the site-wide llms.txt Link.
    if (name === 'Vary' || name === 'Link') out.headers.append(name, value)
    else out.headers.set(name, value)
  }
  return out
}

/** The built file for this request, the 404 page, or 405 for anything but GET and HEAD. */
async function file(request: Request, env: Env): Promise<Response> {
  const response = await env.ASSETS.fetch(request)
  // A missing or extra slash is permanent. Cloudflare's own answer, 307, says it's temporary.
  if (response.status === 307) {
    return new Response(null, { status: 308, headers: response.headers })
  }
  if (response.status !== 404) return response

  const { method } = request
  const page = await env.ASSETS.fetch(new Request(new URL('/404', request.url), { method }))
  if (page.status !== 200) return page
  const notFound = new Response(page.body, { status: 404, headers: page.headers })
  notFound.headers.set('Cache-Control', 'no-store')
  notFound.headers.delete('ETag')
  return notFound
}

async function answer(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname

  // 1. Legacy ?article=<id> → current path. An unknown or missing id goes on to a genuine 404.
  if (LEGACY_PATHS.has(path)) {
    const id = url.searchParams.get('article')
    if (id && Object.hasOwn(legacyRedirects, id)) {
      return Response.redirect(APEX + legacyRedirects[id], 301)
    }
  }

  // 2. Removed duplicate → the article that was kept.
  const kept = duplicateTarget(path)
  if (kept) return Response.redirect(APEX + kept + url.search, 301)

  // 3. Search.
  if (/^\/api\/search\/?$/i.test(path)) return search(request, env)

  // 4. Markdown twins. Only extension-less routes (pages) and .md files; other files pass untouched.
  if (path.endsWith('.md')) {
    const response = await file(request, env)
    if (!response.ok) return response
    const canonical = `${APEX}${path.slice(0, -3)}/`
    return withHeaders(response, { Link: `<${canonical}>; rel="canonical"` })
  }
  // 5. Parts of the PDF.
  if (path === '/samlingsvolym.pdf') return withRanges(request, () => file(request, env))
  if (/\.[a-z0-9]+$/i.test(path)) return file(request, env)

  if (prefersMarkdown(request)) {
    const twin = path === '/' ? '/llms.txt' : `${path.replace(/\/+$/, '')}.md`
    const markdown = await env.ASSETS.fetch(new URL(twin, url))
    if (markdown.ok) {
      const body = await markdown.text()
      return withHeaders(new Response(body, markdown), {
        'Content-Type':
          twin === '/llms.txt' ? 'text/plain; charset=utf-8' : 'text/markdown; charset=utf-8',
        Vary: 'Accept',
        // Rough token count (~4 chars/token) so an agent can budget before reading.
        'x-markdown-tokens': String(Math.ceil(body.length / 4)),
      })
    }
  }
  const response = await file(request, env)
  return response.headers.get('Content-Type')?.startsWith('text/html')
    ? withHeaders(response, { Vary: 'Accept' })
    : response
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await answer(request, env)
    // A copy on workers.dev stays out of search. _headers says the same for files.
    return new URL(request.url).hostname.endsWith('.workers.dev')
      ? withHeaders(response, { 'X-Robots-Tag': 'noindex' })
      : response
  },
}
