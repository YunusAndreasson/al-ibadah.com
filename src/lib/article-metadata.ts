import type { CollectionEntry } from 'astro:content'
import { CATEGORY_NAMES, deriveSubcategoryName } from './content-utils'
import { pagePath } from './page-path'

type Article = CollectionEntry<'articles'>

// Keep editorial headings verbatim. Where two different answers share a
// heading, identify the section or the scholar in the search result.
const topics: Record<string, string> = {
  'bon/att-vara-imam-och-bon-bakom-en-imam/obligatorisk-bon-som-utfors-bakom-nagon-som-ber-en':
    'Nattbönen bakom en imam som ber tarāwīḥ',
  'bon/att-vara-imam-och-bon-bakom-en-imam/obligatorisk-bon-som-utfors-bakom-nagon-som-ber-en-2':
    'Obligatorisk och frivillig bön bakom samma imam',
  'troslara/innovationer/kyssa-koranen-2': 'Kyssa Koranen och stryka den över ansiktet',
}

export function articleMetadata(articles: Article[]) {
  const titles = new Map<string, Article[]>()
  const descriptions = new Set<string>()
  const repeated = new Set<string>()
  for (const article of articles) {
    if (pagePath(`/${article.id}/`) !== `/${article.id}/`) continue
    const { title, description } = article.data
    const group = titles.get(title) ?? []
    group.push(article)
    titles.set(title, group)
    if (!description) continue
    if (descriptions.has(description)) repeated.add(description)
    descriptions.add(description)
  }
  return (article: Article) => {
    const { title, description, author, categories } = article.data
    const group = titles.get(title) ?? []
    const [category, section, slug] = article.id.split('/')
    const context =
      author && group.every((other) => other === article || other.data.author !== author)
        ? author
        : slug
          ? deriveSubcategoryName(categories, section)
          : CATEGORY_NAMES[category]
    const label =
      topics[article.id] ?? (group.length > 1 && context ? `${title} – ${context}` : title)
    return {
      title: `${label} - al-Ibadah`,
      description:
        description && repeated.has(description) ? `${label}. ${description}` : description,
    }
  }
}
