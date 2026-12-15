// All 50 states + DC current averages from /state-gas-price-averages/ (one origin request).
import { stateAverages } from '../lib.mjs';

export const endpoint = {
  id: 'aaa-gas-prices--~get_state_gas_prices',
  provider: 'aaa-gas-prices',
  name: 'Get state gas prices',
  description:
    'Returns current average gas prices for all 50 US states plus DC across all four fuel grades (Regular, Mid-Grade, Premium, Diesel). States are listed in alphabetical order by full state name.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: 'aaa-gas-prices--~get_state_gas_prices',
  input: {
    additionalProperties: true,
    type: 'object',
    properties: {},
    required: [],
  },
};

export const handler = async () => {
  const { as_of, states } = await stateAverages();
  const rows = states
    .map(({ state_code, state_name, prices }) => ({
      state_code,
      state_name,
      regular: prices.regular ?? null,
      mid_grade: prices.mid_grade ?? null,
      premium: prices.premium ?? null,
      diesel: prices.diesel ?? null,
    }))
    .sort((a, b) => a.state_name.localeCompare(b.state_name, 'en'));
  return { as_of, currency: 'USD', unit: 'USD per gallon', count: rows.length, states: rows };
};
