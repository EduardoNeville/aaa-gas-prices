// One page of the news archive matching a keyword, newest first by default (one origin request).
import { fetchText, ORIGIN, ToolError } from '../lib.mjs';

const id = 'aaa-gas-prices--~search_news_articles';
const POSTS = `${ORIGIN}/wp-json/wp/v2/posts`;
const FIELDS = 'id,date,slug,link,title,excerpt';

export const endpoint = {
  id,
  provider: 'aaa-gas-prices',
  name: 'search_news_articles',
  description:
    "Searches the AAA gas price news archive (weekly national reports and state-specific releases going back years) by keyword, optionally restricted to a publication date range, and returns one page of matching articles newest-first by default. This is the site's only record of past prices beyond the yesterday/week/month/year comparisons: searching a state name (for example 'Indiana') with a start_date of 2021-01-01 returns every report since 2021 that mentions that state; read the full text with get_news_article_detail using each result's slug. One request per call; page and limit control pagination (limit 1-100, defaults page 1 / limit 10), total_posts and total_pages give the size of the whole match set and has_more tells whether a later page exists. A page beyond the last returns an empty articles list with has_more=false. Malformed dates (not YYYY-MM-DD), a non-asc/desc order, or an out-of-range page/limit return a stale_input error before any request is made.",
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: id,
  input: {
    type: 'object',
    properties: {
      query: {
        description: 'Keyword or phrase to search article titles and bodies for, e.g. a state name such as Indiana.',
        type: 'string',
      },
      start_date: {
        description: 'Earliest publication date to include, ISO date YYYY-MM-DD (inclusive). Omitting places no lower bound.',
        type: 'string',
      },
      end_date: {
        description: 'Latest publication date to include, ISO date YYYY-MM-DD (inclusive). Omitting places no upper bound, i.e. results run until now.',
        type: 'string',
      },
      limit: { description: 'Articles per page, 1 to 100.', type: 'integer' },
      page: { description: '1-based page number of the match set.', type: 'integer' },
      order: { description: 'Sort direction by publication date.', type: 'string' },
    },
    required: ['query'],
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

const dateOrNull = (value, name) => {
  if (value == null) return null;
  const s = String(value).trim();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== s) {
    throw new ToolError('stale_input', `${name} must be a real calendar date as YYYY-MM-DD (e.g. 2021-01-01), got ${JSON.stringify(value)}`);
  }
  return s;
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
  const query = String(input.query ?? '').trim();
  if (!query) throw new ToolError('invalid_input', 'query must be a non-empty search string, e.g. "Indiana"');
  const start_date = dateOrNull(input.start_date, 'start_date');
  const end_date = dateOrNull(input.end_date, 'end_date');
  const order = input.order == null ? 'desc' : String(input.order).trim().toLowerCase();
  if (order !== 'asc' && order !== 'desc') {
    throw new ToolError('stale_input', `order must be "asc" or "desc", got ${JSON.stringify(input.order)}`);
  }
  const limit = intInRange(input.limit, 'limit', 1, 100) ?? 10;
  const page = intInRange(input.page, 'page', 1) ?? 1;

  const params = new URLSearchParams({
    search: query, per_page: String(limit), page: String(page), order, orderby: 'date', _fields: FIELDS,
  });
  if (start_date) params.set('after', `${start_date}T00:00:00`);
  if (end_date) params.set('before', `${end_date}T23:59:59`);

  const base = { query, order, start_date, end_date, page, limit };
  let res;
  try {
    res = await fetchText(`${POSTS}?${params}`, 'application/json');
  } catch (e) {
    if (!pastLastPage(e)) throw e;
    return { ...base, total_posts: null, total_pages: null, has_more: false, articles: [] };
  }

  const total_pages = total(res.headers, 'x-wp-totalpages');
  return {
    ...base,
    total_posts: total(res.headers, 'x-wp-total'),
    total_pages,
    has_more: total_pages == null ? null : page < total_pages,
    articles: JSON.parse(res.text).map(toArticle),
  };
};
