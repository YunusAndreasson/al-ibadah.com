import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import config from '../cloudflare.config'
import worker, { type Env } from '../src/worker'

const PDF = Uint8Array.from({ length: 10_000 }, (_, i) => i % 251)

/** Cloudflare's file server, for a site where every page and its Markdown twin exist except `nope`. */
async function files(input: Request | URL | string): Promise<Response> {
  const request = input instanceof Request ? input : new Request(input)
  const { pathname, href } = new URL(request.url)
  const known = !/nope|\.php$/.test(pathname)
  if (known && !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  const answer = (body: BodyInit, type: string, status = 200) =>
    new Response(request.method === 'HEAD' ? null : body, {
      status,
      headers: { 'Content-Type': type, ETag: '"1"', 'Cache-Control': 'public, max-age=0' },
    })
  if (pathname === '/samlingsvolym.pdf') {
    // In chunks, as Cloudflare streams it.
    const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) {
        for (let i = 0; i < PDF.length; i += 1000) controller.enqueue(PDF.slice(i, i + 1000))
        controller.close()
      },
    })
    return answer(stream, 'application/pdf')
  }
  if (pathname === '/404') return answer('missing page', 'text/html; charset=utf-8')
  if (!known) return new Response(null, { status: 404 })
  if (/\.\w+$/.test(pathname)) return answer(`twin of ${href}`, 'text/plain')
  if (pathname.endsWith('/')) return answer('page', 'text/html; charset=utf-8')
  return new Response(null, { status: 307, headers: { Location: `${pathname}/` } })
}

const env: Env = {
  ASSETS: { fetch: files },
  AI: {
    autorag: () => ({
      search: async () => ({
        chunks: [{ text: '**Svar:** Ja.', score: 0.9, item: { key: 'bon/a.md' } }],
      }),
    }),
  },
}

function get(url: string, headers: Record<string, string> = {}, method = 'GET') {
  const request = new Request(url, {
    method,
    headers: { Accept: 'text/html,*/*;q=0.8', ...headers },
  })
  return worker.fetch(request, env)
}

test('old and removed URLs reach the kept article in one permanent redirect', async () => {
  const dir = 'https://al-ibadah.com/allmosa/blandat-om-allmosa'
  const kept = `${dir}/valgorenhet-sadaqat-och-allmosa-zakat-om-de-galler`
  const redirects: [string, string][] = [
    ['https://al-ibadah.com/index.php?article=1613', `${kept}/`],
    ['https://al-ibadah.com/admin/index.php?article=1613', `${kept}/`],
    [`${kept}-2/`, `${kept}/`],
    [`${kept}-2`, `${kept}/`],
    [`${kept}-2?x=1`, `${kept}/?x=1`],
    [`${kept}-2.md`, `${kept}.md`],
  ]
  for (const [from, to] of redirects) {
    const response = await get(from)
    assert.equal(response.status, 301, from)
    assert.equal(response.headers.get('Location'), to, from)
  }
  for (const id of ['99999', '', 'constructor']) {
    assert.equal((await get(`https://al-ibadah.com/index.php?article=${id}`)).status, 404, id)
  }
})

test('only a client that asks for Markdown gets the Markdown twin', async () => {
  const page = 'https://al-ibadah.com/fasta/nattbon/'

  const html = await get(page)
  assert.equal(await html.text(), 'page')
  assert.equal(html.headers.get('Vary'), 'Accept')
  const less = await get(page, { Accept: 'text/html, text/markdown;q=0.5' })
  assert.equal(await less.text(), 'page')

  for (const url of [page, page.slice(0, -1)]) {
    const markdown = await get(url, { Accept: 'text/markdown, text/html;q=0.5' })
    assert.equal(await markdown.text(), 'twin of https://al-ibadah.com/fasta/nattbon.md')
    assert.equal(markdown.headers.get('Content-Type'), 'text/markdown; charset=utf-8')
    assert.equal(markdown.headers.get('Vary'), 'Accept')
  }

  const root = await get('https://al-ibadah.com/', { Accept: 'text/markdown' })
  assert.equal(await root.text(), 'twin of https://al-ibadah.com/llms.txt')

  const twin = await get('https://al-ibadah.com/fasta/nattbon.md')
  assert.equal(twin.headers.get('Link'), `<${page}>; rel="canonical"`)
})

test('a missing slash is a permanent redirect, and a missing page is never cached', async () => {
  const bare = await get('https://al-ibadah.com/bon')
  assert.equal(bare.status, 308)
  assert.equal(bare.headers.get('Location'), '/bon/')

  for (const path of ['/nope', '/nope.md', '/_astro/nope.js']) {
    const missing = await get(`https://al-ibadah.com${path}`)
    assert.equal(missing.status, 404, path)
    assert.equal(await missing.text(), 'missing page', path)
    assert.equal(missing.headers.get('Cache-Control'), 'no-store', path)
    assert.equal(missing.headers.get('ETag'), null, path)
    assert.equal((await get(`https://al-ibadah.com${path}`, {}, 'POST')).status, 405, path)
  }
})

test('the search answers with the passage, and asks nothing for an empty question', async () => {
  const found = await get('https://al-ibadah.com/api/search?q=tarawih')
  const { results, answer } = (await found.json()) as {
    results: { path: string }[]
    answer: { paragraphs: string[] }
  }
  assert.deepEqual([results[0].path, answer.paragraphs], ['/bon/a', ['Ja.']])
  assert.equal(found.headers.get('Cache-Control'), 'public, max-age=300')

  const empty = await get('https://al-ibadah.com/api/search')
  assert.deepEqual(await empty.json(), { results: [], answer: null })
  assert.equal(empty.headers.get('Cache-Control'), 'no-store')
})

test('the PDF can be fetched in parts', async () => {
  const url = 'https://al-ibadah.com/samlingsvolym.pdf'
  const parts: [string, number, number][] = [
    ['bytes=0-99', 0, 99],
    ['bytes=950-2050', 950, 2050],
    ['bytes=9990-', 9990, 9999],
    ['bytes=-10', 9990, 9999],
    ['bytes=9000-99999', 9000, 9999],
  ]
  for (const [range, start, end] of parts) {
    const part = await get(url, { Range: range })
    assert.equal(part.status, 206, range)
    assert.equal(part.headers.get('Content-Range'), `bytes ${start}-${end}/10000`, range)
    assert.deepEqual(new Uint8Array(await part.arrayBuffer()), PDF.slice(start, end + 1), range)
  }
  for (const range of ['bytes=10000-', 'bytes=5-2', 'bytes=-0']) {
    const outside = await get(url, { Range: range })
    assert.equal(outside.status, 416, range)
    assert.equal(outside.headers.get('Content-Range'), 'bytes */10000', range)
  }

  // The whole file: no range, several ranges, or a download that began with another version.
  const whole: Record<string, string>[] = [
    {},
    { Range: 'bytes=0-1,4-5' },
    { Range: 'bytes=-' },
    { Range: 'bytes=0-99', 'If-Range': '"0"' },
  ]
  for (const headers of whole) {
    const response = await get(url, headers)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Accept-Ranges'), 'bytes')
    assert.equal((await response.arrayBuffer()).byteLength, PDF.length)
  }
  assert.equal((await get(url, { Range: 'bytes=0-99', 'If-Range': '"1"' })).status, 206)
  assert.equal((await get(url, { Range: 'bytes=0-99' }, 'HEAD')).status, 200)
})

test('no answer from workers.dev can be indexed, and every answer from the domain can', async () => {
  for (const path of ['/', '/bon', '/nope', '/index.php?article=1613', '/api/search', '/bon.md']) {
    const copy = await get(`https://al-ibadah-site.example.workers.dev${path}`)
    assert.equal(copy.headers.get('X-Robots-Tag'), 'noindex', path)
    const live = await get(`https://al-ibadah.com${path}`)
    assert.equal(live.headers.get('X-Robots-Tag'), null, path)
  }
})

test('the Worker runs first for every section, and not for files that need nothing from it', () => {
  const patterns = config.worker.assets.runWorkerFirst.map(
    (pattern) => new RegExp(`^${pattern.replaceAll('.', '\\.').replaceAll('*', '.*')}$`)
  )
  const first = (path: string) => patterns.some((pattern) => pattern.test(path))

  // The content collection's own list: `pattern: '{troslara,renhet,…}/…'`.
  const sections = readFileSync('src/content.config.ts', 'utf8')
    .match(/pattern: '\{([\w,]+)\}/)?.[1]
    .split(',') as string[]
  const pages = readdirSync('src/pages')
    .filter((name) => name.endsWith('.astro') && name !== 'index.astro')
    .map((name) => name.slice(0, -'.astro'.length))
  assert.ok(sections.length >= 8 && pages.length >= 3)
  for (const name of [...sections, ...pages]) assert.ok(first(`/${name}`), `/${name}`)
  for (const name of sections) {
    for (const path of [`/${name}.md`, `/${name}/a`, `/${name}/a/b`, `/${name}/a/b.md`]) {
      assert.ok(first(path), path)
    }
  }
  for (const path of ['/', '/new/', '/index.html']) assert.ok(first(path), path)
  for (const path of ['/_astro/a.js', '/robots.txt', '/sitemap-0.xml', '/favicon.svg']) {
    assert.ok(!first(path), path)
  }
})
