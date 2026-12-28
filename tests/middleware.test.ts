import assert from 'node:assert/strict'
import { test } from 'node:test'
import { onRequest } from '../functions/_middleware'

const HTML = { 'Content-Type': 'text/html; charset=utf-8' }

/** Runs the middleware in front of a site where every page and its Markdown twin exist. */
function get(url: string, accept = 'text/html,*/*;q=0.8') {
  return onRequest({
    request: new Request(url, { headers: { Accept: accept } }),
    env: { ASSETS: { fetch: async (input) => new Response(`twin of ${input}`) } },
    next: async () => new Response('page', { headers: HTML }),
  })
}

test('old and removed URLs reach the kept article in one permanent redirect', async () => {
  const dir = 'https://al-ibadah.com/allmosa/blandat-om-allmosa'
  const kept = `${dir}/valgorenhet-sadaqat-och-allmosa-zakat-om-de-galler`
  const redirects: [string, string][] = [
    ['https://www.al-ibadah.com/index.php?article=1613', `${kept}/`],
    ['https://al-ibadah.com/admin/index.php?article=1613', `${kept}/`],
    [`${kept}-2/`, `${kept}/`],
    [`${kept}-2`, `${kept}/`],
    [`${kept}-2.md`, `${kept}.md`],
    ['https://www.al-ibadah.com/bon/?x=1', 'https://al-ibadah.com/bon/?x=1'],
  ]
  for (const [from, to] of redirects) {
    const response = await get(from)
    assert.equal(response.status, 301, from)
    assert.equal(response.headers.get('Location'), to, from)
  }
  assert.equal((await get('https://al-ibadah.com/index.php?article=99999')).status, 200)
})

test('only a client that asks for Markdown gets the Markdown twin', async () => {
  const page = 'https://al-ibadah.com/fasta/nattbon/'

  const html = await get(page)
  assert.equal(await html.text(), 'page')
  assert.equal(html.headers.get('Vary'), 'Accept')
  assert.equal(await (await get(page, 'text/html, text/markdown;q=0.5')).text(), 'page')

  const markdown = await get(page, 'text/markdown, text/html;q=0.5')
  assert.equal(await markdown.text(), 'twin of https://al-ibadah.com/fasta/nattbon.md')
  assert.equal(markdown.headers.get('Content-Type'), 'text/markdown; charset=utf-8')
  assert.equal(markdown.headers.get('Vary'), 'Accept')

  const root = await get('https://al-ibadah.com/', 'text/markdown')
  assert.equal(await root.text(), 'twin of https://al-ibadah.com/llms.txt')

  const twin = await get('https://al-ibadah.com/fasta/nattbon.md')
  assert.equal(twin.headers.get('Link'), `<${page}>; rel="canonical"`)
})
