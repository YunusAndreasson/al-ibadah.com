import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindings, triggers } from 'cf/config'
import config from '../cloudflare.config'
import { checkBuildSettings, ShipError, shapeOf } from '../scripts/ship-guard'
import build from '../wrangler.config'

const { domains: _, ...worker } = { domains: undefined, ...config.worker }
const beside = { worker: { ...worker, workersDev: true } }
const live = { worker: { ...worker, domains: ['al-ibadah.com'], workersDev: false } }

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
  const { worker: noDomain } = change(live, {}) as { worker: { domains?: string[] } }
  delete noDomain.domains

  const refused: [string, unknown, RegExp][] = [
    ['another Worker', change(beside, { name: 'openarabic-site' }), /names "openarabic-site"/],
    ['another domain', change(live, { domains: ['example.com'] }), /two shapes/],
    ['a second domain', change(live, { domains: ['al-ibadah.com', 'example.com'] }), /two shapes/],
    ['www', change(live, { domains: ['al-ibadah.com', 'www.al-ibadah.com'] }), /two shapes/],
    ['an empty domain list', change(live, { domains: [] }), /two shapes/],
    ['no domain and no workers.dev', { worker: noDomain }, /two shapes/],
    ['the domain and workers.dev', change(live, { workersDev: true }), /two shapes/],
    ['workers.dev left to its default', change(beside, { workersDev: undefined }), /two shapes/],
    ['preview URLs', change(beside, { previewUrls: true }), /preview URLs/],
    [
      'a route',
      change(live, { triggers: [triggers.fetch({ pattern: 'al-ibadah.com/*' } as never)] }),
      /also sets triggers/,
    ],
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
