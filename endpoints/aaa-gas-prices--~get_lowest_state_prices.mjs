// Cheapest-first view of the same /state-gas-price-averages/ table (one origin request).
import { stateAverages } from '../lib.mjs';

export const endpoint = {
  id: 'aaa-gas-prices--~get_lowest_state_prices',
  provider: 'aaa-gas-prices',
  name: 'Get lowest state prices',
  description:
    'Returns all states sorted by lowest average regular gas price ascending. Useful for identifying the cheapest states for gasoline.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: 'aaa-gas-prices--~get_lowest_state_prices',
  input: {
    additionalProperties: true,
    type: 'object',
    properties: {},
    required: [],
  },
};

export const handler = async () => {
  const { as_of, states } = await stateAverages();
  // A state without a regular price cannot be ranked, so it sorts last.
  const key = (row) => (row.regular == null ? Infinity : row.regular);
  const statesByPrice = states
    .map(({ state_code, state_name, prices }) => ({
      state_code,
      state_name,
      regular: prices.regular ?? null,
      mid_grade: prices.mid_grade ?? null,
      premium: prices.premium ?? null,
      diesel: prices.diesel ?? null,
    }))
    .sort((a, b) => key(a) - key(b))
    .map((row, i) => ({ rank: i + 1, ...row }));
  return { as_of, currency: 'USD', unit: 'USD per gallon', count: statesByPrice.length, states: statesByPrice };
};
