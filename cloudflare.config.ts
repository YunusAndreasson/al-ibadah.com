import { bindings, defineConfig, triggers } from 'cf/config'

// A plain object, never a function: scripts/ship.ts has to see the one config that ships, and it
// refuses every setting it doesn't know. wrangler.config.ts holds the build settings.
export default defineConfig({
  worker: {
    // The one Worker this site ships to. The ship script refuses any other name, so a copied
    // config can't overwrite another Worker on the account.
    name: 'al-ibadah-site',

    // No newer than the workerd that wrangler installs, or the local check won't start.
    compatibilityDate: '2026-10-23',

    entrypoint: './src/worker/index.ts',
    assets: {
      // The Worker runs first for every page, because the same address answers with Markdown when
      // the request asks for it, and Cloudflare can't choose by that header. The other files
      // (/_astro, robots.txt, the sitemaps, the images) are answered without it, which is free and
      // unlimited. An address that isn't a file always reaches the Worker: the old addresses,
      // /api/search and the 404 page need no pattern here.
      //
      // No `!` patterns and no `notFoundHandling`: with either, Cloudflare answers a missing
      // address itself, and a missing /_astro file would be cached for a year as a 404.
      //
      // A new section needs its line here. tests/worker.test.ts fails until it has one.
      runWorkerFirst: [
        '/',
        '/*/',
        '/*.html',
        '/index',
        '/404',
        '/allmosa*',
        '/biografier*',
        '/blandat*',
        '/bon*',
        '/fasta*',
        '/om*',
        '/renhet*',
        '/termer*',
        '/troslara*',
        '/vallfard*',
        '/samlingsvolym.pdf',
      ],
    },

    env: {
      ASSETS: bindings.assets(),
      // Cloudflare AI Search, instance `al-ibadah-search`: src/worker/search.ts.
      AI: bindings.ai(),
    },

    // No `observability`: a log line holds the visitor's search question, and the site promises
    // not to keep personal data.

    // The site's one address, moved here from Cloudflare Pages on 2026-12-28. A route and no
    // `domains`, because a custom domain needs the DNS record gone first (scripts/ship-guard.ts).
    // The zone keeps a proxied record for the domain, or the route gets no traffic. www is a
    // redirect rule on the zone.
    triggers: [triggers.fetch({ pattern: 'al-ibadah.com/*', zone: 'al-ibadah.com' })],
    workersDev: false,
    previewUrls: false,
  },
})
