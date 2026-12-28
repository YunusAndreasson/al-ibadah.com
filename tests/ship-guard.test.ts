import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindings, triggers } from 'cf/config'
import config from '../cloudflare.config'
import { checkBuildSettings, ShipError, shapeOf } from '../scripts/ship-guard'
import build from '../wrangler.config'

const { triggers: _, ...worker } = config.worker as typeof config.worker & { triggers?: unknown }
const route = (pattern: string) => triggers.fetch({ pattern, zone: 'al-ibadah.com' })
const beside = { worker: { ...worker, workersDev: true } }
const live = { worker: { ...worker, triggers: [route('al-ibadah.com/*')], workersDev: false } }

test('the config in the repo has one of the two shapes that may ship', () => {
  assert.ok(['beside', 'live'].includes(shapeOf(config)))
  assert.equal(shapeOf(beside), 'beside')
  assert.equal(shapeOf(live), 'live')
  checkBuildSettings(build)
})

test('every other config is refused, with the reason', () => {
  const change = (base: { worker: object }, extra: object) => ({
    worker: { ...base.worker, ...extra },
  })
  const { worker: noRoute } = change(live, {}) as { worker: { triggers?: unknown[] } }
  delete noRoute.triggers

  const refused: [string, unknown, RegExp][] = [
    ['another Worker', change(beside, { name: 'openarabic-site' }), /names "openarabic-site"/],
    ['another domain', change(live, { triggers: [route('example.com/*')] }), /two shapes/],
    ['www too', change(live, { triggers: [route('*al-ibadah.com/*')] }), /two shapes/],
    ['a part of the site', change(live, { triggers: [route('al-ibadah.com/om/*')] }), /two shapes/],
    [
      'a schedule',
      change(live, {
        triggers: [route('al-ibadah.com/*'), triggers.scheduled({ schedule: '0 * * * *' })],
      }),
      /two shapes/,
    ],
    ['an empty list of routes', change(live, { triggers: [] }), /two shapes/],
    ['no route and no workers.dev', { worker: noRoute }, /two shapes/],
    ['the route and workers.dev', change(live, { workersDev: true }), /two shapes/],
    ['workers.dev left to its default', change(beside, { workersDev: undefined }), /two shapes/],
    ['preview URLs', change(beside, { previewUrls: true }), /preview URLs/],
    ['a custom domain', change(live, { domains: ['al-ibadah.com'] }), /also sets domains/],
    ['logs', change(beside, { observability: { enabled: true } }), /also sets observability/],
    ['a container', { ...beside, containers: [] }, /also sets containers/],
    ['a function', () => beside, /plain object/],
    ['a promise', Promise.resolve(beside), /plain object/],
    ['a function for the Worker', { worker: () => beside.worker }, /plain object/],
    ['other code', change(beside, { entrypoint: './src/other.ts' }), /entrypoint/],
    ['no code', change(beside, { entrypoint: undefined }), /entrypoint/],
    [
      'a pattern that skips the Worker',
      change(beside, { assets: { runWorkerFirst: ['/*', '!/_astro/*'] } }),
      /runWorkerFirst/,
    ],
    [
      'a 404 page of its own',
      change(beside, { assets: { runWorkerFirst: ['/'], notFoundHandling: '404-page' } }),
      /also sets notFoundHandling/,
    ],
    ['no search', change(beside, { env: { ASSETS: bindings.assets() } }), /ASSETS.*AI/],
    ['one more binding', change(beside, { env: { ...worker.env, X: { type: 'kv' } } }), /ASSETS/],
  ]
  for (const [what, exported, reason] of refused) {
    assert.throws(
      () => shapeOf(exported),
      (error) => error instanceof ShipError && reason.test(error.message),
      what
    )
  }
  assert.throws(() => checkBuildSettings({ ...build, assetsDirectory: './public' }), ShipError)
  assert.throws(() => checkBuildSettings(() => build), ShipError)
})
