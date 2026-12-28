# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Purpose

This is a reading-focused site. The content — Islamic scholarly texts in Swedish — is the product. Every decision should serve **readability**, **clean aesthetics**, and **fast performance**. Typography, whitespace, and navigation exist to make long-form religious text easy and pleasant to read. Prefer simplicity over cleverness; remove friction rather than adding features.

## Commands

```bash
pnpm dev              # Start dev server
pnpm build            # Validate content + build (runs validate scripts first)
pnpm typecheck        # Astro check + tsc --noEmit
pnpm lint             # Biome check
pnpm lint:fix         # Biome check --write
pnpm extract:glossary # Regenerate src/data/glossary.ts from content + italicized-terms.json
pnpm validate         # Validate frontmatter and markdown structure
pnpm validate:terms   # Validate Arabic transliteration consistency
pnpm test             # Unit tests in tests/ (node:test through tsx)
pnpm knip             # Unused files, exports and dependencies
pnpm verify           # lint + knip + typecheck + glossary check + tests + build (run before finishing; CI runs it)
pnpm pdf              # dist/samlingsvolym.pdf via Typst (needs `typst`)
pnpm og:image         # public/og-image.png from scripts/og-image.html (needs Chrome/Chromium)
pnpm ship             # Build + PDF + publish to Cloudflare Workers (see Deploy)
pnpm ship:dry         # The same without the upload, checked on a local server
```

## Deploy

`pnpm ship` builds the site, generates the PDF (`pnpm pdf`), then `scripts/ship.ts` publishes `dist/` and
`src/worker/` as the Cloudflare Worker `al-ibadah-site`: guard, rehearsal that can't reach Cloudflare, upload,
check of what is served, rollback if the check fails. CI only verifies (`.github/workflows/verify.yml`), it never deploys.
Ask the owner before every publish. Requires `cf auth login` or `CLOUDFLARE_API_TOKEN`.

- `cloudflare.config.ts` has one of two shapes, and `scripts/ship-guard.ts` refuses every other: *beside* (workers.dev only,
  noindex) and *live* (al-ibadah.com only). Live is the route `al-ibadah.com/*`, not a custom domain, and needs a
  proxied DNS record on the zone.
- `www` isn't on the Worker: a redirect rule on the Cloudflare zone sends it to the bare domain (README, Deploy).
- cf 1.4 runs `astro build` for an Astro project, which makes no Worker and empties `dist/`. So the script bundles with
  `cf-wrangler build` and deploys with `cf deploy --prebuilt`.
- Never run a bare `cf deploy` or `wrangler deploy`: nothing is checked, and without `pnpm pdf` the footer's download
  link breaks.

## Architecture

**Astro 7 static site** (SSG) with Preact islands (raw Preact, not React/compat), with a small Worker in front, on Cloudflare Workers. Content is ~1,650 markdown articles about Islamic jurisprudence in Swedish.

### Content Pipeline

Articles live in `content/{category}/{subcategory?}/article.md` across 8 categories. The content collection is defined in `src/content.config.ts` with a glob loader that excludes `_index.md` files.

**Markdown processing chain** (`markdown.processor: unified({...})` in `astro.config.mjs`; Astro 7 defaults to Sätteri, so the unified processor from `@astrojs/markdown-remark` is what keeps these remark/rehype plugins running):
1. `remark-gfm` → `remark-smartypants` → `remark-glossary-terms` (custom) → rehype
2. `rehype-raw` → `rehype-slug` → `rehype-qa-labels` (custom)

The two custom plugins:
- **remark-glossary-terms** — Matches italicized Arabic terms and Swedish terms against the glossary, wrapping them with tooltip `data-definition` attributes
- **rehype-qa-labels** — Adds `.qa-label` class to `**Fråga:**` / `**Svar:**` paragraphs

### Glossary System

Three-tier data flow:
1. `src/data/italicized-terms.json` — Canonical source of truth for all terms with transliterations and definitions
2. `scripts/extract-glossary-definitions.ts` — Merges JSON with footnote definitions extracted from content
3. `src/data/glossary.ts` — **Auto-generated** (do not edit manually), consumed by the remark plugin

### Homepage Content Selection

The homepage shows occasion-driven article sections:
- `src/lib/hijri/` — Gregorian↔Hijri conversion, `detectOccasions()` for Islamic calendar events (Ramadan, Hajj, Eid, etc.)
- `src/lib/content-selection/selector.ts` — `getStartpageSections()` picks articles based on active occasions, with daily rotation seeding for variety
- Everything runs at build time in `index.astro` (occasions, sections, "om ~N dagar"), so the homepage only changes when the site is rebuilt

### Preact Islands

Six islands:
- `ui/ThemeToggle`, `ui/SearchIsland` (lazy-loads `SearchDialog`), `ui/MobileMenu` — `client:idle` in Header
- `ui/ShareButton`, `ui/CopyButton` — `client:idle` in ArticleRenderer
- `startpage/AskSearch` — `client:load` on the index page

### Search

- **Ctrl+K** (`SearchDialog`) fetches `/search-index.json` (`src/pages/search-index.json.ts`) on first open and matches titles, then subcategory Arabic terms, through `normalizeArabic` (so "tarawih" finds "tarāwīḥ"; å ä ö stay distinct). `findNormalized` maps matches back for the highlight.
- **AI search** (`AskSearch`, and the AI section of `SearchDialog`) calls `/api/search`, which the Worker answers (`src/worker/search.ts`): it queries Cloudflare AI Search `al-ibadah-search` retrieval-only — never generated text.

### The Worker

`src/worker/` doesn't run under `astro dev` (use `pnpm ship:dry`, or `pnpm build` and `pnpm exec wrangler dev --experimental-new-config --local`).
Cloudflare answers a built file by itself, free of charge, and the Worker answers the paths in `runWorkerFirst` (`cloudflare.config.ts`) and
every address that isn't a file. A new section needs its line there.
- `index.ts` — 301s legacy `/index.php?article=<id>` URLs via `src/data/legacy-redirects.ts` (generated by `pnpm generate:redirects` from each article's `original_id`, first step of `pnpm build`), removed duplicate articles via the hand-kept `src/data/duplicate-redirects.ts` (old `-2` URL and its `.md` twin → the kept article; the copy's `original_id` follows too). It also turns Cloudflare's 307 for a missing slash into a 308, and sends the 404 page with `no-store`. Path redirects go here, not in `public/_redirects`, which Workers would also apply to what the Worker fetches.
- `ranges.ts` — parts of the PDF (206, 416), since Workers' static files ignore `Range`
- `public/_headers` applies to files, also when the Worker fetches them, but not to answers it builds itself
- `search.ts` — the AI search endpoint above

### Agent access

The site is built to be read by AI agents (ChatGPT, Claude, Perplexity) as well as people:
- **Markdown twins** — `src/pages/[...path].md.ts` emits `<path>.md` for every category, subcategory and article (`/fasta.md`, `/fasta/nattbon.md`, `/fasta/nattbon/<slug>.md`): the raw article body under a metadata header. Rendering lives in `src/lib/agent-markdown.ts`; pages advertise their twin with `<link rel="alternate" type="text/markdown">` (`markdownPath` prop on BaseLayout).
- **`/llms.txt`** (`src/pages/llms.txt.ts`) — llmstxt.org map: categories → subcategory `.md` indexes.
- **Content negotiation** — `src/worker/index.ts` serves the twin for `Accept: text/markdown` (Accept header only, never User-Agent), adds `Vary: Accept`, and gives `.md` files a canonical `Link` header back to the HTML page.
- **robots.txt** — every crawler allowed, with `Content-Signal: search=yes, ai-input=yes, ai-train=yes` (matches CC BY 4.0). JSON-LD carries `license` and git-based `dateModified` (`src/lib/git-lastmod.ts`, which also feeds the sitemap's lastmod).

### Routing

File-based pages in `src/pages/`:
- `[category]/index.astro` — Subcategory listing
- `[category]/[subcategory]/index.astro` — Article listing
- `[category]/[slug].astro` and `[category]/[subcategory]/[slug].astro` — Article pages

### Analytics

`BaseLayout.astro` loads Cloudflare Web Analytics (`static.cloudflareinsights.com/beacon.min.js`,
manual snippet — Cloudflare's auto-injection doesn't work here). It is cookieless and stores no
personal data; the owner chose it deliberately, so keep it. No other analytics, ads or cookies.
Visitors learn of it from one quiet sentence in the Kontakt section of `/om`; keep it low-key.
If a CSP is ever added, allow `https://static.cloudflareinsights.com` in script-src and
`https://cloudflareinsights.com` in connect-src.

### Styling

Tailwind CSS 4 via Vite plugin. Design tokens (colors, fonts) defined in `src/styles/app.css` using CSS custom properties with oklch colors. Light/dark mode via `.dark` class toggled by inline script in BaseLayout.

## Conventions

- **Path alias**: `~/` maps to `src/` (configured in both `tsconfig.json` and `astro.config.mjs`)
- **Formatting**: Biome with single quotes, no semicolons, 2-space indent, 100 char line width
- **Arabic transliteration**: Uses a specific scholarly convention — see `src/data/italicized-terms.json` for canonical spellings. Key: ḥ(ح) ṣ(ص) ṭ(ط) ḍ(ض) ẓ(ظ) k̲h(خ) s̲h(ش) t̲h(ث) d̲h(ذ) g̲h(غ) with macrons (ā ī ū) and ´(ع) '(ء)
- **Language**: UI text and content are in Swedish. Code comments and variable names are in English. Repo docs (README, CONTRIBUTING, SECURITY) are in English; issue templates are in Swedish for readers.
- **Licenses**: code MIT (`LICENSE`), translations CC BY 4.0 (`content/LICENSE`, also stated on `/om`).

## Dependency constraints

- **TypeScript stays on 6.x.** `astro check` (in `pnpm typecheck`) needs TypeScript's JS API, which the native TS 7 compiler doesn't ship; Dependabot ignores the major.
- **`compressHTML`** is left at Astro 7's `'jsx'` default: it renders the same text as Astro 6 did. `true` adds visible spaces (e.g. before `.arabic-inline` subtitles).
