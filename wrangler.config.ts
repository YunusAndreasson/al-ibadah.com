import { defineWranglerConfig } from 'wrangler/experimental-config'

// Build settings only. cf bundles the Worker with wrangler; everything about the Worker itself
// is in cloudflare.config.ts.
export default defineWranglerConfig({
  assetsDirectory: './dist',
  types: { generate: false },
})
