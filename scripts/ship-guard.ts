/**
 * The rules cloudflare.config.ts must keep before scripts/ship.ts uses it. Everything is
 * allowed by name, so a setting nobody has thought about stops the publish.
 */

// Constants, never arguments: the one Worker this site may replace, and the one domain it serves.
export const WORKER = 'al-ibadah-site'
export const DOMAIN = 'al-ibadah.com'
const ROUTE = { type: 'fetch', pattern: `${DOMAIN}/*`, zone: DOMAIN }
const ENTRYPOINT = './src/worker/index.ts'

/**
 * `beside`: a copy on workers.dev, next to the live site and out of search engines.
 * `live`: on al-ibadah.com and nowhere else, through a route on the zone. A custom domain would need
 * the domain's DNS record gone first, and for up to half an hour some visitors couldn't find the site.
 */
export type Shape = 'beside' | 'live'

/** A reason to stop, for the person who ships. */
export class ShipError extends Error {}

export function fail(message: string): never {
  throw new ShipError(message)
}

type Plain = Record<string, unknown>

/** A function or a promise could answer cf with another name or domain than it answers here. */
function plain(value: unknown, what: string): Plain {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || 'then' in value) {
    fail(`${what} must be a plain object, never a function or a promise.`)
  }
  return value as Plain
}

function only(value: Plain, known: string[], what: string): void {
  const extra = Object.keys(value).filter((key) => !known.includes(key))
  if (extra.length > 0) fail(`${what} also sets ${extra.join(', ')}. Decide first, then allow it.`)
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Which of the two allowed shapes the config has. Throws a ShipError for every other config. */
export function shapeOf(exported: unknown): Shape {
  const file = 'cloudflare.config.ts'
  const config = plain(exported, `${file}'s export`)
  const worker = plain(config.worker, `${file}'s \`worker\``)

  if (worker.name !== WORKER) {
    fail(`${file} names "${worker.name}". Only ${WORKER} may ship from here.`)
  }
  // Other Workers come in as further keys of the config; domains, schedules and logs of the Worker.
  only(config, ['worker'], file)
  only(
    worker,
    [
      'name',
      'compatibilityDate',
      'entrypoint',
      'assets',
      'env',
      'triggers',
      'workersDev',
      'previewUrls',
    ],
    file
  )
  if (worker.entrypoint !== ENTRYPOINT) fail(`${file} must set \`entrypoint\` to ${ENTRYPOINT}.`)

  const assets = plain(worker.assets, `${file}'s \`assets\``)
  only(assets, ['runWorkerFirst'], `${file}'s \`assets\``)
  const patterns = assets.runWorkerFirst
  if (!Array.isArray(patterns) || patterns.some((p) => typeof p !== 'string' || p[0] !== '/')) {
    // With a `!` pattern, Cloudflare answers a missing address itself: no redirect, no 404 page.
    fail(`${file}'s \`runWorkerFirst\` must be a list of paths, none of them starting with "!".`)
  }
  if (!same(worker.env, { ASSETS: { type: 'assets' }, AI: { type: 'ai' } })) {
    fail(`${file} must bind exactly ASSETS (the files) and AI (the search).`)
  }

  if (worker.previewUrls !== false) fail(`${file} must keep preview URLs off.`)
  if (!('triggers' in worker) && worker.workersDev === true) return 'beside'
  if (same(worker.triggers, [ROUTE]) && worker.workersDev === false) return 'live'
  fail(
    `${file} must have one of two shapes: no \`triggers\` and \`workersDev: true\`, or the one route \`${ROUTE.pattern}\` and \`workersDev: false\`.`
  )
}

/** wrangler.config.ts may say where the files are, and nothing else. */
export function checkBuildSettings(exported: unknown): void {
  const settings = plain(exported, "wrangler.config.ts's export")
  if (!same(settings, { assetsDirectory: './dist', types: { generate: false } })) {
    fail('wrangler.config.ts may only set `assetsDirectory` to ./dist and turn off `types`.')
  }
}
