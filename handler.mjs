// Catalog module for the AAA gas price stand-in: PROVIDER, ENDPOINTS and HANDLERS
// in Openoid's native free-handler shape (see openoid/src/free-data.mjs).
// Ids are listed once, in BRIEF order, so a missing or duplicated row cannot load.
import * as evChargingPrices from './endpoints/aaa-gas-prices--~get_ev_charging_prices.mjs';
import * as highestRecordedPrices from './endpoints/aaa-gas-prices--~get_highest_recorded_prices.mjs';
import * as lowestMetroPrices from './endpoints/aaa-gas-prices--~get_lowest_metro_prices.mjs';
import * as lowestStatePrices from './endpoints/aaa-gas-prices--~get_lowest_state_prices.mjs';
import * as metroPricesByState from './endpoints/aaa-gas-prices--~get_metro_prices_by_state.mjs';
import * as nationalAverage from './endpoints/aaa-gas-prices--~get_national_average.mjs';
import * as newsArticleDetail from './endpoints/aaa-gas-prices--~get_news_article_detail.mjs';
import * as newsArticles from './endpoints/aaa-gas-prices--~get_news_articles.mjs';
import * as priceChangeByMetro from './endpoints/aaa-gas-prices--~get_price_change_by_metro.mjs';
import * as priceChangeByState from './endpoints/aaa-gas-prices--~get_price_change_by_state.mjs';
import * as stateGasPrices from './endpoints/aaa-gas-prices--~get_state_gas_prices.mjs';
import * as statePriceDetails from './endpoints/aaa-gas-prices--~get_state_price_details.mjs';
import * as searchNewsArticles from './endpoints/aaa-gas-prices--~search_news_articles.mjs';

export const PROVIDER = {
  id: 'aaa-gas-prices',
  name: 'AAA Gas Prices',
  description: 'National, state and metro US fuel prices, current and historical, plus EV charging costs and AAA fuel news, read from the anonymous public site.',
  url: 'https://gasprices.aaa.com',
  docs_url: 'https://parse.bot/marketplace/gasprices-aaa-com-api',
};

const SOURCES = [
  ['aaa-gas-prices--~get_ev_charging_prices', evChargingPrices],
  ['aaa-gas-prices--~get_highest_recorded_prices', highestRecordedPrices],
  ['aaa-gas-prices--~get_lowest_metro_prices', lowestMetroPrices],
  ['aaa-gas-prices--~get_lowest_state_prices', lowestStatePrices],
  ['aaa-gas-prices--~get_metro_prices_by_state', metroPricesByState],
  ['aaa-gas-prices--~get_national_average', nationalAverage],
  ['aaa-gas-prices--~get_news_article_detail', newsArticleDetail],
  ['aaa-gas-prices--~get_news_articles', newsArticles],
  ['aaa-gas-prices--~get_price_change_by_metro', priceChangeByMetro],
  ['aaa-gas-prices--~get_price_change_by_state', priceChangeByState],
  ['aaa-gas-prices--~get_state_gas_prices', stateGasPrices],
  ['aaa-gas-prices--~get_state_price_details', statePriceDetails],
  ['aaa-gas-prices--~search_news_articles', searchNewsArticles],
];

const ids = SOURCES.map(([id]) => id);
if (new Set(ids).size !== ids.length) throw new Error(`duplicate endpoint id in handler.mjs: ${ids.join(', ')}`);

export const ENDPOINTS = [];
export const HANDLERS = {};
for (const [id, mod] of SOURCES) {
  if (!mod.endpoint) throw new Error(`missing endpoint export for ${id}`);
  if (mod.endpoint.id !== id) throw new Error(`endpoint id mismatch: expected ${id}, got ${mod.endpoint.id}`);
  if (mod.endpoint.provider !== PROVIDER.id) throw new Error(`${id}: provider must be ${PROVIDER.id}`);
  if (mod.endpoint.handler !== id) throw new Error(`${id}: handler must equal the endpoint id`);
  if (typeof mod.handler !== 'function') throw new Error(`missing handler function for ${id}`);
  ENDPOINTS.push(mod.endpoint);
  HANDLERS[id] = mod.handler;
}
