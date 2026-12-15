// One page of the public WordPress news feed, newest first (one origin request).
import { fetchText, ORIGIN, ToolError } from '../lib.mjs';

const id = 'aaa-gas-prices--~get_news_articles';
const POSTS = `${ORIGIN}/wp-json/wp/v2/posts`;
const FIELDS = 'id,date,slug,link,title,excerpt';

export const endpoint = {
  id,
  provider: 'aaa-gas-prices',
  name: 'List fuel news',
  description:
    'Returns recent AAA gas price news articles with pagination support. Results include article title, publication date, excerpt, slug, and link. Uses WordPress REST API.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: id,
  input: {
    type: 'object',
    properties: {
      limit: { description: 'Maximum number of articles per page.', type: 'integer' },
      page: { description: 'Page number for pagination.', type: 'integer' },
    },
    required: [],
    additionalProperties: false,
  },
};

// WP renders titles/excerpts as HTML with entities; the API contract is plain text.
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
};
const entity = (match, name) => {
  if (name[0] !== '#') return NAMED[name.toLowerCase()] ?? match;
  const cp = Number(name[1].toLowerCase() === 'x' ? `0x${name.slice(2)}` : name.slice(1));
  return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match;
};
const plain = (html) =>
  String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/&(#x?[0-9a-f]+|\w+);/gi, entity).replace(/\s+/g, ' ').trim();

const intInRange = (value, name, min, max) => {
  if (value == null) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || (max != null && n > max)) {
    const range = max == null ? `at least ${min}` : `from ${min} to ${max}`;
    throw new ToolError('stale_input', `${name} must be an integer ${range}, got ${JSON.stringify(value)}`);
  }
  return n;
};

const total = (headers, name) => {
  const n = Number(headers[name]);
  return Number.isFinite(n) ? n : null;
};

// WordPress answers a page past the last one with HTTP 400 code rest_post_invalid_page_number;
// every other failure (429, 5xx, network) must surface instead of becoming an empty list.
const pastLastPage = (e) => e instanceof ToolError && /upstream responded 400:[\s\S]*rest_post_invalid_page_number/.test(e.message);

const toArticle = (post) => ({
  id: post.id,
  slug: post.slug,
  title: plain(post.title?.rendered),
  date: post.date,
  excerpt: plain(post.excerpt?.rendered),
  link: post.link,
});

export const handler = async (input = {}) => {
  const limit = intInRange(input.limit, 'limit', 1, 100) ?? 20;
  const page = intInRange(input.page, 'page', 1) ?? 1;
  const url = `${POSTS}?per_page=${limit}&page=${page}&_fields=${FIELDS}`;

  let res;
  try {
    res = await fetchText(url, 'application/json');
  } catch (e) {
    if (!pastLastPage(e)) throw e;
    return { page, limit, total_posts: null, total_pages: null, has_more: false, articles: [] };
  }

  const total_pages = total(res.headers, 'x-wp-totalpages');
  return {
    page,
    limit,
    total_posts: total(res.headers, 'x-wp-total'),
    total_pages,
    has_more: total_pages == null ? null : page < total_pages,
    articles: JSON.parse(res.text).map(toArticle),
  };
};
