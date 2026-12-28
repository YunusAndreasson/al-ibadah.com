import { unified } from '@astrojs/markdown-remark'
import preact from '@astrojs/preact'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'
import rehypeRaw from 'rehype-raw'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'
import remarkSmartypants from 'remark-smartypants'
import { visit } from 'unist-util-visit'
import { rehypeQaLabels } from './plugins/rehype-qa-labels.ts'
import { remarkGlossaryTerms } from './plugins/remark-glossary-terms.ts'
import { lastmodFor } from './src/lib/git-lastmod.ts'
import { pagePath } from './src/lib/page-path.ts'

export default defineConfig({
  site: 'https://al-ibadah.com',
  output: 'static',
  prefetch: { defaultStrategy: 'hover' },
  integrations: [
    preact(),
    sitemap({
      // HTML pages only: the .md twins and llms.txt are for agents, not the index.
      filter: (page) => {
        const path = new URL(page).pathname
        return !/\.(md|txt)$/.test(path) && pagePath(path) === path
      },
      serialize(item) {
        // <lastmod> from git history helps search engines schedule crawls.
        const path = new URL(item.url).pathname.replace(/^\/|\/$/g, '')
        const lastmod = lastmodFor(path)
        if (lastmod) item.lastmod = lastmod
        return item
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    // The Worker (src/worker) doesn't run in Astro dev. Only proxy search, without local credentials.
    server: {
      proxy: {
        '^/api/search(?:[?]|$)': {
          target: 'https://al-ibadah.com',
          changeOrigin: true,
          configure(proxy) {
            proxy.on('proxyReq', (request) => {
              request.removeHeader('cookie')
              request.removeHeader('authorization')
            })
          },
        },
      },
    },
    resolve: {
      alias: {
        '~': '/src',
      },
    },
  },
  markdown: {
    // Astro 7 defaults to Sätteri; the glossary and Q&A plugins are remark/rehype
    // plugins, so the content stays on the unified pipeline.
    processor: unified({
      remarkPlugins: [
        remarkGfm,
        [remarkSmartypants, { quotes: true, dashes: 'oldschool', ellipses: true, backticks: true }],
        remarkGlossaryTerms,
      ],
      rehypePlugins: [
        rehypeRaw,
        rehypeSlug,
        rehypeQaLabels,
        () => (tree) => {
          visit(tree, 'element', (node) => {
            if (node.tagName === 'a' && typeof node.properties.href === 'string') {
              node.properties.href = pagePath(node.properties.href)
            }
          })
        },
      ],
      remarkRehype: {
        allowDangerousHtml: true,
        footnoteLabel: 'Fotnoter',
        footnoteLabelProperties: { className: ['sr-only'] },
      },
    }),
  },
})
