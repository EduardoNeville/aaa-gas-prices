// Full text of one news article, looked up by slug (one origin request).
import { fetchText, ORIGIN, ToolError } from '../lib.mjs';

const id = 'aaa-gas-prices--~get_news_article_detail';
const POSTS = `${ORIGIN}/wp-json/wp/v2/posts`;
const FIELDS = 'id,date,slug,link,title,excerpt,content';

export const endpoint = {
  id,
  provider: 'aaa-gas-prices',
  name: 'Get fuel news article',
  description:
    'Returns the full content of a specific news article identified by its URL slug. The slug is obtainable from get_news_articles results.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: id,
  input: {
    type: 'object',
    properties: {
      slug: {
        description:
          'Article URL slug (e.g. national-gas-average-drops-nearly-20-cents-in-one-week). Obtainable from get_news_articles results.',
        type: 'string',
      },
    },
    required: ['slug'],
    additionalProperties: false,
  },
};

// WP renders the body as HTML with entities; the API contract is plain text.
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
};
const entity = (match, name) => {
  if (name[0] !== '#') return NAMED[name.toLowerCase()] ?? match;
  const cp = Number(name[1].toLowerCase() === 'x' ? `0x${name.slice(2)}` : name.slice(1));
  return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
};
const decode = (html) => String(html ?? '').replace(/&(#x?[0-9a-f]+|\w+);/gi, entity);
const plain = (html) => decode(String(html ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// Block ends become paragraph breaks, which the response keeps as blank lines.
const bodyText = (html) =>
  decode(String(html ?? '').replace(/<br\s*\/?>|<\/(?:p|h[1-6]|li|blockquote|div|tr|figcaption)>/gi, '\n').replace(/<[^>]*>/g, ' '))
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');

export const handler = async (input = {}) => {
  const slug = String(input.slug ?? '').trim();
  if (!slug) {
    throw new ToolError('invalid_input', 'slug is required: the article URL slug from get_news_articles, e.g. "pump-prices-continue-falling-but-remain-higher-than-last-year"');
  }

  const { text } = await fetchText(`${POSTS}?slug=${encodeURIComponent(slug)}&_fields=${FIELDS}`, 'application/json');
  const [post] = JSON.parse(text);
  if (!post) throw new ToolError('not_found', `no news article has the slug ${JSON.stringify(slug)}`);

  return {
    id: post.id,
    slug: post.slug,
    title: plain(post.title?.rendered),
    date: post.date,
    link: post.link,
    excerpt: plain(post.excerpt?.rendered),
    content_text: bodyText(post.content?.rendered),
  };
};
