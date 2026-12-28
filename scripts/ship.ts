/**
 * `pnpm ship`: builds the site and the PDF, then runs this, which publishes dist/ and the Worker
 * as `al-ibadah-site` (cloudflare.config.ts), checks that Cloudflare serves exactly this build,
 * and goes back to the previous version if it doesn't. It uses cf's login, or
 * CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, and it asks nothing, so it needs no terminal. The
 * first publish in the live shape takes the domain from Cloudflare Pages, also without a question.
 *
 * `pnpm ship:dry`: everything except the upload. cf bundles and validates, then Cloudflare's own
 * local server serves the same files and Worker, and the same checks run against it. That server
 * comes from `wrangler dev`, because `cf dev` starts Astro's. It needs no login, and the AI
 * search isn't called.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import cloudflareConfig from '../cloudflare.config'
import { duplicateRedirects } from '../src/data/duplicate-redirects'
import { legacyRedirects } from '../src/data/legacy-redirects'
import wranglerConfig from '../wrangler.config'
import {
  checkBuildSettings,
  DOMAIN,
  fail,
  type Shape,
  ShipError,
  shapeOf,
  WORKER,
} from './ship-guard'

const ROOT = resolve(import.meta.dirname, '..')
const DIST = join(ROOT, 'dist')
const bin = (name: string) => join(ROOT, 'node_modules/.bin', name)
const LIVE = `https://${DOMAIN}`
const PDF = '/samlingsvolym.pdf'

const log = (step: string, detail: string) => console.log(`[${step}] ${detail}`)
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const built = (path: string) => readFileSync(join(DIST, path))

function guard(): Shape {
  const shape = shapeOf(cloudflareConfig)
  checkBuildSettings(wranglerConfig)
  for (const name of ['index.html', '404.html', '_headers', 'llms.txt', PDF]) {
    if (!existsSync(join(DIST, name))) fail(`dist/${name} is missing: run \`pnpm ship\`.`)
  }
  const where =
    shape === 'live'
      ? `on ${DOMAIN} alone, wherever that domain is now`
      : 'on workers.dev, beside the live site'
  log('guard', `cloudflare.config.ts names ${WORKER}, ${where}`)
  return shape
}

/** The served site against dist/, as a list of problems. */
async function check(origin: string, shape: Shape): Promise<string[]> {
  const problems: string[] = []
  const expect = (ok: boolean, what: string) => {
    if (!ok) problems.push(what)
  }
  const get = async (path: string, headers: Record<string, string> = {}) => {
    const response = await fetch(origin + path, { redirect: 'manual', headers })
    const header = (name: string) => response.headers.get(name) ?? ''
    // Every answer on workers.dev must be out of search, and none on the domain.
    const hidden = header('x-robots-tag').includes('noindex')
    expect(
      hidden === (shape === 'beside'),
      `${path} ${hidden ? 'carries' : 'lacks'} X-Robots-Tag: noindex`
    )
    const body = new Uint8Array(await response.arrayBuffer())
    // The local server puts its own address where the Worker wrote the domain.
    const location = header('location').replace(origin, LIVE)
    return { status: response.status, header, body, location }
  }
  const serves = (answer: { status: number; body: Uint8Array }, file: string) =>
    answer.status === 200 && sha(answer.body) === sha(built(file))

  const home = await get('/', { Accept: 'text/html' })
  expect(serves(home, 'index.html'), `/ is not this build's home page (${home.status})`)
  expect(/\baccept\b/i.test(home.header('vary')), '/ lacks Vary: Accept')
  expect(home.header('x-frame-options') === 'DENY', '/ lacks the headers of _headers')

  const bare = await get('/om')
  expect(
    bare.status === 308 && bare.location.replace(LIVE, '') === '/om/',
    `/om answers ${bare.status}, not a permanent redirect to /om/`
  )

  const markdown = await get('/fasta/', { Accept: 'text/markdown' })
  expect(serves(markdown, 'fasta.md'), '/fasta/ is not Markdown for a client that asks for it')
  expect(
    markdown.header('content-type') === 'text/markdown; charset=utf-8',
    `/fasta/ as Markdown is "${markdown.header('content-type')}"`
  )

  // Never cached: the address may be a page in the next build.
  for (const path of ['/no-such-page', '/_astro/no-such-file.js', '/_headers']) {
    const missing = await get(path)
    expect(
      missing.status === 404 && sha(missing.body) === sha(built('404.html')),
      `${path} is not the 404 page (${missing.status})`
    )
    expect(missing.header('cache-control') === 'no-store', `${path} may be cached as missing`)
  }

  const [id, article] = Object.entries(legacyRedirects)[0]
  const [copy] = duplicateRedirects
  for (const [from, to] of [
    [`/index.php?article=${id}`, article],
    [copy.from, copy.to],
  ]) {
    const { status, location } = await get(from)
    expect(status === 301 && location === LIVE + to, `${from} doesn't redirect to ${to}`)
  }

  const script = readdirSync(join(DIST, '_astro')).find((name) => name.endsWith('.js'))
  const asset = await get(`/_astro/${script}`)
  expect(serves(asset, `_astro/${script}`), `/_astro/${script} is not this build's file`)
  expect(asset.header('cache-control').includes('immutable'), '/_astro is not cached for good')

  const pdf = built(PDF)
  const part = await get(PDF, { Range: 'bytes=1000-1099' })
  expect(
    part.status === 206 &&
      part.header('content-range') === `bytes 1000-1099/${pdf.length}` &&
      sha(part.body) === sha(pdf.subarray(1000, 1100)),
    `${PDF} doesn't answer a request for a part (${part.status})`
  )

  const search = await get('/api/search')
  expect(
    search.status === 200 && search.header('content-type').startsWith('application/json'),
    `/api/search answers ${search.status}`
  )
  return problems
}

/** A new version can take a few seconds to reach every location, so the checks retry until `wait` runs out. */
async function smoke(origin: string, shape: Shape, wait: number): Promise<string[]> {
  const deadline = Date.now() + wait
  for (;;) {
    let problems: string[]
    try {
      problems = await check(origin, shape)
    } catch (error) {
      problems = [`request failed: ${(error as Error).message}`]
    }
    if (problems.length === 0 || Date.now() >= deadline) return problems
    await sleep(3000)
  }
}

/** One real question, asked at most three times: it's the only proof that the AI binding works. */
async function searchProblem(origin: string): Promise<string | undefined> {
  let problem = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(5000)
    try {
      const response = await fetch(`${origin}/api/search?q=tarawih`)
      const { results } = (await response.json()) as { results: unknown[] }
      if (response.status === 200 && results.length > 0) return undefined
      problem = `the AI search answers ${response.status} with ${results.length} results`
    } catch (error) {
      problem = `the AI search failed: ${(error as Error).message}`
    }
  }
  return problem
}

/** www is the zone's redirect rule, not this Worker, so a fault there is a note and no rollback. */
async function wwwNote(): Promise<string | undefined> {
  const fix = 'Look at the redirect rule for www on the zone (README, Deploy).'
  try {
    const response = await fetch(`https://www.${DOMAIN}/bon/?x=1`, { redirect: 'manual' })
    const location = response.headers.get('location')
    if (response.status === 301 && location === `${LIVE}/bon/?x=1`) return undefined
    return `www.${DOMAIN} answers ${response.status} (${location ?? 'no address'}). ${fix}`
  } catch (error) {
    return `www.${DOMAIN} doesn't answer (${(error as Error).message}). ${fix}`
  }
}

/**
 * cf without a terminal, also when this script has one, so that it does the same thing
 * everywhere. On a terminal it would stop to ask before it takes the domain from Pages.
 */
const cf = (args: string[], env: NodeJS.ProcessEnv = {}) =>
  spawnSync(bin('cf'), args, {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

type Deploy = { type?: string; worker_name?: string; version_id?: string; targets?: string[] }

/**
 * Bundles the Worker and puts it with the files in .cloudflare/output, where cf deploys it from.
 * `cf deploy` alone would run `astro build` instead, which makes no Worker without Astro's
 * Cloudflare adapter and empties dist/, the PDF too. cf-wrangler is the build tool that cf runs
 * for a project without a framework.
 */
function bundle(): void {
  const { status } = spawnSync(bin('cf-wrangler'), ['build'], { cwd: ROOT, stdio: 'inherit' })
  if (status !== 0) fail('cf-wrangler build failed.')
}

/**
 * `cf deploy`, and cf's own record of what it did, or undefined if it failed. cf shares
 * wrangler's deploy code and writes that record to the file this variable names, but its docs
 * don't list the variable: rehearse() proves that it still works before every upload.
 */
function deploy(args: string[], env: NodeJS.ProcessEnv = {}): Deploy | undefined {
  const dir = mkdtempSync(join(tmpdir(), 'al-ibadah-ship-'))
  const output = join(dir, 'out.ndjson')
  try {
    const result = cf(['deploy', '--prebuilt', ...args], {
      ...env,
      WRANGLER_OUTPUT_FILE_PATH: output,
    })
    console.log(`${result.stdout}${result.stderr}`.trim())
    if (result.status !== 0) return undefined
    const lines = existsSync(output) ? readFileSync(output, 'utf8').split('\n') : []
    const records = lines.filter(Boolean).map((line) => JSON.parse(line) as Deploy)
    return records.findLast((record) => record.type === 'deploy') ?? {}
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Bundles, then the deploy as a dry run, with a made-up token and an API address nobody answers on, so it can't upload even if the flag were ignored. */
function rehearse(): void {
  bundle()
  const plan = deploy(['--dry-run'], {
    CLOUDFLARE_API_BASE_URL: 'http://127.0.0.1:9',
    CLOUDFLARE_API_TOKEN: 'rehearsal',
    CLOUDFLARE_ACCOUNT_ID: 'rehearsal',
  })
  if (!plan) fail('cf deploy --dry-run failed.')
  if (plan.worker_name !== WORKER) {
    fail(
      `cf would deploy "${plan.worker_name}", not ${WORKER}. Look for a variable that overrides the name.`
    )
  }
  log('rehearsal', 'cf accepts the config, the Worker and the files (dry run, nothing sent)')
}

const freePort = () =>
  new Promise<number>((done, reject) => {
    const server = createServer().once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => done(typeof address === 'object' && address ? address.port : 0))
    })
  })

async function dry(shape: Shape): Promise<void> {
  rehearse()

  const port = await freePort()
  const inspector = await freePort()
  // The host the Worker and _headers see, so that the local run is checked as the copy is served.
  const host = shape === 'live' ? DOMAIN : `${WORKER}.local.workers.dev`
  const server = spawn(
    bin('wrangler'),
    [
      'dev',
      '--experimental-new-config',
      '--local',
      '--ip=127.0.0.1',
      `--port=${port}`,
      `--inspector-port=${inspector}`,
      `--local-upstream=${host}`,
      '--show-interactive-dev-session=false',
      '--log-level=error',
    ],
    { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] }
  )
  const origin = `http://127.0.0.1:${port}`
  try {
    const deadline = Date.now() + 60_000
    while (!(await fetch(origin).catch(() => undefined))) {
      if (server.exitCode !== null) fail(`The local server exited with ${server.exitCode}.`)
      if (Date.now() > deadline) fail("The local server didn't answer within a minute.")
      await sleep(500)
    }
    const problems = await smoke(origin, shape, 0)
    if (problems.length > 0) {
      fail(`The local server doesn't serve the build right:\n  ${problems.join('\n  ')}`)
    }
    log('smoke', `${origin}, as ${host}, serves this build`)
  } finally {
    server.kill('SIGTERM')
  }
}

/** The version that serves now, to go back to. Undefined before the first deploy. */
function current(): string | undefined {
  const { status, stdout, stderr } = cf(['workers', 'deployments', 'list', '--worker', WORKER])
  if (status !== 0) {
    if (/"code":\s*10007\b/.test(stdout + stderr)) return undefined
    fail(`cf workers deployments list failed:\n${stderr || stdout}`)
  }
  type List = { deployments?: { versions?: { version_id: string; percentage: number }[] }[] }
  // The newest deployment is the one that takes the traffic.
  const versions = (JSON.parse(stdout) as List).deployments?.[0]?.versions
  return (
    versions?.find((version) => version.percentage === 100)?.version_id ??
    fail(
      "The live deployment isn't one version at 100%, so there's no single version to go back to. Look in the dashboard first."
    )
  )
}

/** cf has no rollback command: sending all traffic to an old version is what wrangler's did. */
const rollbackArgs = (version: string, reason: string) => [
  'workers',
  'deployments',
  'create',
  '--worker',
  WORKER,
  '--body',
  JSON.stringify({
    strategy: 'percentage',
    versions: [{ version_id: version, percentage: 100 }],
    annotations: { 'workers/message': reason },
  }),
]

/** True only when Cloudflare's answer names that version, alone and at 100%. The answer isn't printed: it holds the account's email. */
function rollBack(version: string, reason: string): boolean {
  const { status, stdout } = cf(rollbackArgs(version, reason))
  if (status !== 0) return false
  try {
    const { versions } = JSON.parse(stdout) as {
      versions: { version_id: string; percentage: number }[]
    }
    return (
      versions.length === 1 && versions[0].version_id === version && versions[0].percentage === 100
    )
  } catch {
    return false
  }
}

function commitMessage(): string {
  const git = (...args: string[]) =>
    spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout?.trim() ?? ''
  const dirty = git('status', '--porcelain') === '' ? '' : ' plus uncommitted changes'
  return `${git('rev-parse', '--short=12', 'HEAD')}${dirty}: ${git('log', '-1', '--format=%s')}`.slice(
    0,
    100
  )
}

/** Where the copy answers, when the deploy's targets are exactly what the shape allows. */
function originOf(targets: string[], shape: Shape): string | undefined {
  if (targets.length !== 1) return undefined
  if (shape === 'live') {
    return /^(https:\/\/)?al-ibadah\.com( \(custom domain\))?$/.test(targets[0]) ? LIVE : undefined
  }
  return new RegExp(`^https://${WORKER}\\.[\\w-]+\\.workers\\.dev$`).test(targets[0])
    ? targets[0]
    : undefined
}

async function publish(shape: Shape): Promise<void> {
  rehearse()
  const previous = current()
  log(
    'now',
    previous
      ? `${WORKER} serves version ${previous}`
      : `${WORKER} doesn't exist yet; this is its first deploy`
  )

  const message = commitMessage()
  log('upload', `${message}. cf tells how it went when it's done`)
  const deployed = deploy(['--message', message])
  if (!deployed) {
    fail(
      `cf deploy failed, perhaps halfway. ${WORKER} serves version ${current() ?? 'none'} now, and served ${previous ?? 'none'} before. Look before you ship again.`
    )
  }
  const { version_id: version, worker_name: worker, targets = [] } = deployed
  if (!version) fail('cf deploy reported no version. Look at what is served before you ship again.')
  if (worker !== WORKER) fail(`cf deployed "${worker}", not ${WORKER}.`)
  log('upload', `version ${version}, ${message}; targets ${targets.join(', ') || 'none'}`)

  // A new address needs its DNS record and certificate, which can take minutes; after that a
  // version spreads in seconds.
  const wait = previous ? 180_000 : 900_000
  const origin = originOf(targets, shape)
  let problems = [`the deploy's targets aren't the one expected: ${targets.join(', ') || 'none'}`]
  if (origin) {
    problems = await smoke(origin, shape, wait)
    const problem = problems.length === 0 && (await searchProblem(origin))
    if (problem) problems.push(problem)
  }
  if (origin && problems.length === 0) {
    log('smoke', `${origin} serves this build, and the AI search answers`)
    const note = shape === 'live' && (await wwwNote())
    if (note) log('note', note)
    return
  }

  const lines = [`The new version doesn't serve the build right:\n  ${problems.join('\n  ')}`]
  if (!previous) {
    lines.push(
      "There's no earlier version to go back to, so it stays up. Fix the cause and ship again."
    )
  } else if (rollBack(previous, `ship: smoke failed on ${version}`)) {
    lines.push(`${WORKER} is back on ${previous}.`)
  } else {
    const command = rollbackArgs(previous, 'rollback by hand')
      .map((arg) => (/^[\w-]+$/.test(arg) ? arg : `'${arg}'`))
      .join(' ')
    lines.push(
      `THE ROLLBACK FAILED. ${WORKER} may still serve the failed version. Run: pnpm exec cf ${command}`
    )
  }
  fail(lines.join('\n'))
}

try {
  const args = process.argv.slice(2)
  if (args.some((arg) => arg !== '--dry-run')) {
    fail(`Unknown argument: ${args.join(' ')}. The only option is --dry-run.`)
  }
  const shape = guard()
  await (args.length > 0 ? dry(shape) : publish(shape))
} catch (error) {
  if (!(error instanceof ShipError)) throw error
  console.error(`\n${error.message}`)
  process.exitCode = 1
}
