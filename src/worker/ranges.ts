/**
 * Byte ranges for a file. Workers' static files ignore `Range` and answer 200 with the whole
 * file; on Pages, Cloudflare's cache answered 206. The PDF is 13 MB, so a phone that loses the
 * connection halfway should be able to ask for the rest.
 *
 * The file is read as a stream and only the asked part is kept: a PDF reader asks for many
 * parts at once, and a Worker has 128 MB for all of them.
 */

/** One Worker version holds one PDF, so an isolate counts its bytes once. */
const sizes = new Map<string, number>()

async function sizeOf(path: string, body: ReadableStream<Uint8Array>): Promise<number> {
  let size = 0
  for await (const chunk of body) size += chunk.length
  sizes.set(path, size)
  return size
}

/** Bytes `start` to `end`, both included. */
async function slice(body: ReadableStream<Uint8Array>, start: number, end: number) {
  const part = new Uint8Array(end - start + 1)
  let offset = 0
  for await (const chunk of body) {
    const from = Math.max(start - offset, 0)
    const to = Math.min(end + 1 - offset, chunk.length)
    if (from < to) part.set(chunk.subarray(from, to), offset + from - start)
    offset += chunk.length
    if (offset > end) break
  }
  return part
}

const offering = (file: Response): Response => {
  const out = new Response(file.body, file)
  out.headers.set('Accept-Ranges', 'bytes')
  return out
}

/**
 * The part of a file that `Range` asks for. `load` fetches the whole file, as often as it's
 * called. A list of several ranges gets the whole file, which HTTP allows.
 */
export async function withRanges(
  request: Request,
  load: () => Promise<Response>
): Promise<Response> {
  let file = await load()
  if (file.status !== 200) return file

  const range = request.headers.get('Range')?.match(/^bytes=(\d*)-(\d*)$/)
  // A download that began with an earlier PDF must start over, not go on in this one.
  const ifRange = request.headers.get('If-Range')
  const stale = ifRange !== null && ifRange !== file.headers.get('ETag')
  if (!file.body || !range || range[0] === 'bytes=-' || stale) return offering(file)

  const path = new URL(request.url).pathname
  let size = sizes.get(path)
  if (size === undefined) {
    size = await sizeOf(path, file.body)
    file = await load()
    if (file.status !== 200 || !file.body) return file
  }

  const [, first, last] = range
  const start = first === '' ? Math.max(0, size - Number(last)) : Number(first)
  const end = first === '' || last === '' ? size - 1 : Math.min(Number(last), size - 1)
  const headers = new Headers(file.headers)
  if (start > end) {
    await file.body?.cancel()
    headers.delete('Content-Type')
    headers.set('Content-Range', `bytes */${size}`)
    return new Response(null, { status: 416, headers })
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
  return new Response(await slice(file.body as ReadableStream<Uint8Array>, start, end), {
    status: 206,
    headers,
  })
}
