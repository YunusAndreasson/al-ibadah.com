<h1 align="center">al-Ibadah</h1>

<p align="center">
  Islamic rulings in Swedish: 1,633 answers from recognised scholars,<br>
  translated, sourced and set for reading.
</p>

<p align="center">
  <a href="https://al-ibadah.com"><b>al-ibadah.com</b></a> ·
  <a href="#development">Development</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="#license">License</a>
</p>

<p align="center">
  <a href="https://github.com/YunusAndreasson/al-ibadah.com/actions/workflows/verify.yml"><img src="https://github.com/YunusAndreasson/al-ibadah.com/actions/workflows/verify.yml/badge.svg" alt="verify"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/code-MIT-blue" alt="Code: MIT"></a>
  <a href="content/LICENSE"><img src="https://img.shields.io/badge/texts-CC%20BY%204.0-lightgrey" alt="Texts: CC BY 4.0"></a>
</p>

<br>

<img src=".github/assets/article.webp" alt="An article on al-ibadah.com: the question about praying tarāwīḥ in sets of four, answered by Ibn Bāz, with its source under the byline. Arabic terms are underlined with a wavy line; the definition of sunnah is open in a tooltip over the text.">

al-Ibadah (العبادة, worship) collects fatwas by scholars such as Ibn Bāz,
Muḥammad bin Sālih al-´Uthaymīn and the Permanent Committee, translated into
Swedish. Each article is one question and its answer, with the book it comes
from. The texts are the product, so the site is built to be read: one serif
column, no ads and no cookies. Visits are counted anonymously with Cloudflare
Web Analytics, which stores no personal data.

## Features

- **Set for long reading.** Source Serif 4 at a 65-character measure for the
  text, Inter for the interface. The fonts are self-hosted subsets that
  include the combining marks the transliteration needs (k̲h, s̲h), which the
  standard Latin slices leave out.
- **A glossary inside the text.** 183 Arabic terms, each with one canonical
  transliteration, 133 of them with a definition. At build time a remark plugin
  finds the italicised ones that have a definition and attaches it. It opens on
  hover or tap, so a reader never leaves the page to look a word up. Footnotes
  open the same way.
- **The Hijri calendar picks the homepage.** The build converts the date to
  the Islamic calendar and leads with what's coming: Ramadan, the Hajj season,
  the day of Arafah, the Eids, Ashura.
- **Search by title or by question.** Ctrl+K filters titles and Arabic terms
  as you type, from a static index, without needing the diacritics: `tarawih`
  finds tarāwīḥ. A question in your own words goes to
  Cloudflare AI Search, retrieval only: the answer is the scholar's own
  passage with a link to the article, never text a model wrote.
- **Twenty years of links still work.** The old PHP site served articles at
  `/index.php?article=N`. A Cloudflare Worker sends each of the 1,651 old ids to
  its article with a 301.
- **Also a book.** `pnpm pdf` typesets every article into one PDF with Typst,
  with real footnotes and Swedish hyphenation.

<table>
  <tr>
    <td width="50%"><img src=".github/assets/home.webp" alt="The homepage: a question box for asking in your own words, then a section headed Snart: Ramadan, om ~91 dagar, with articles about tarāwīḥ and fasting."></td>
    <td width="50%"><img src=".github/assets/search.webp" alt="The Ctrl+K search open over the homepage with the question hur många böneenheter är tarawih, and the AI search listing four articles on tarāwīḥ with the passage that answers it."></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Homepage</b>, three months before Ramadan</sub></td>
    <td align="center"><sub><b>Search</b>, a question in plain Swedish</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/assets/article-dark.webp" alt="The tarāwīḥ article in dark mode: warm off-white text on near-black."></td>
    <td width="50%"><img src=".github/assets/phones.webp" alt="The same article on a phone, in light and dark mode side by side."></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Dark mode</b>, following the system or a toggle</sub></td>
    <td align="center"><sub><b>On a phone</b>, light and dark</sub></td>
  </tr>
</table>

## Development

Node 22.23 or newer and pnpm 11 (pinned under `packageManager`).

```sh
pnpm install
pnpm dev       # http://localhost:4321
pnpm verify    # what CI runs: lint, unused code, type check, tests, validation, build
```

| Command | What it does |
| --- | --- |
| `pnpm dev` | Dev server |
| `pnpm build` | Legacy redirect map, content and transliteration validation, then the static build into `dist/` |
| `pnpm verify` | `lint` + `knip` + `typecheck` + `validate:glossary` + `test` + `build` |
| `pnpm test` | Unit tests in `tests/`: the Hijri occasions, the Worker, and what may be published |
| `pnpm validate` | Frontmatter and Markdown structure of every article |
| `pnpm validate:terms` | Arabic terms against the canonical spellings |
| `pnpm validate:glossary` | That `src/data/glossary.ts` matches the terms file and the footnotes |
| `pnpm extract:glossary` | Regenerates `src/data/glossary.ts` from the terms file and the articles' footnotes |
| `pnpm pdf` | The collected volume, `dist/samlingsvolym.pdf` (needs [Typst](https://typst.app)) |
| `pnpm og:image` | Renders the social card, `public/og-image.png`, from `scripts/og-image.html` |
| `pnpm ship` | Build, PDF, then publish to Cloudflare Workers and check what it serves |
| `pnpm ship:dry` | The same without the upload, checked on a local server |

`pnpm dev` forwards `/api/search` queries to the production site. Title and term
matching runs locally. The Worker doesn't run there: `pnpm ship:dry` checks it on
Cloudflare's local server, and to click around, run `pnpm build` and then
`pnpm exec wrangler dev --experimental-new-config --local`.

### Layout

```
content/              the articles, one Markdown file per URL
src/pages/            routes: categories, subcategories, articles, glossary, RSS
src/components/       Astro components and the Preact islands (search, menu, theme, share)
src/lib/hijri/        Hijri conversion and occasion detection
src/data/             italicized-terms.json (the glossary's source) and generated data
plugins/              remark-glossary-terms, rehype-qa-labels
src/worker/           the Cloudflare Worker: old addresses, Markdown for agents, /api/search
scripts/              validation, generators, PDF, font subsetting
tests/                unit tests (node:test)
```

Markdown goes through unified: `remark-gfm`, `remark-smartypants`, the
glossary plugin, then `rehype-raw`, `rehype-slug` and the plugin that styles
the **Fråga:** and **Svar:** labels. An article's frontmatter:

```yaml
title: 'Nattbönen sker i omgångar om två [bönecykler]'
author: Ibn ´Abdullāh Ibn Bāz
source: Muḥammad bin ´Abdul-´Azīz al-Musnad (1422), Fatawa Islamiyah. Volym 3. …
categories: [Fasta (Sawm), Ramadanens nattbön]
original_id: 1410           # the old /index.php?article= id, for the redirect
description: 'Detta är inte föreskrivet. …'
```

### Deploy

`pnpm ship` publishes `dist/` and the Worker in `src/worker/` as the Cloudflare
Worker `al-ibadah-site`. It rehearses first, then checks that Cloudflare serves
exactly this build, and goes back to the previous version if it doesn't. It needs
`pnpm exec cf auth login`, or `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`;
there is no deploy from CI.

`cloudflare.config.ts` says what is published where, in one of two shapes. The
script refuses every other:

- **beside**: no `triggers`, `workersDev: true`. A copy on workers.dev that search
  engines are told to skip.
- **live**: the route `al-ibadah.com/*`, `workersDev: false`. The zone's DNS record for
  the domain has to be proxied. Where it points doesn't matter: the Worker answers first.

`www.al-ibadah.com` isn't on the Worker. A redirect rule on the Cloudflare zone
sends it to the bare domain, with the path and the query kept:

| | |
| --- | --- |
| When | `http.host eq "www.al-ibadah.com"` |
| Then | 301 to `concat("https://al-ibadah.com", http.request.uri.path)`, preserve query string |
| DNS | a proxied record for `www`, for example `CNAME www al-ibadah.com` |

## Under the hood

- [Astro 7](https://astro.build), static output, with
  [Preact](https://preactjs.com) islands
- [Tailwind CSS 4](https://tailwindcss.com)
- [unified](https://unifiedjs.com) with remark and rehype for the Markdown
- [hijri-rrule](https://www.npmjs.com/package/hijri-rrule) for the Islamic
  calendar
- [Typst](https://typst.app) for the PDF
- [Cloudflare Workers](https://workers.cloudflare.com) and
  [AI Search](https://developers.cloudflare.com/ai-search/)
- [Biome](https://biomejs.dev) and [knip](https://knip.dev) for lint and
  unused code

## License

The code is [MIT](LICENSE). The Swedish translations in `content/` are
[CC BY 4.0](content/LICENSE): share and adapt them freely, crediting
al-Ibadah as the source.
