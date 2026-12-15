import { statePage } from '../lib.mjs';

const STATE_CODE = {
  description: 'Two-letter US state code (e.g. TX, CA, NY, FL). All 50 states and DC are supported.',
  type: 'string',
};

export const endpoint = {
  id: 'aaa-gas-prices--~get_metro_prices_by_state',
  provider: 'aaa-gas-prices',
  name: 'Get metro prices by state',
  description:
    'Returns gas price data for all metro/city areas within a given state, including current and historical prices (yesterday, week ago, month ago, year ago) for all fuel grades. Each metro includes top-level regular/mid_grade/premium/diesel current prices for convenience.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: 'aaa-gas-prices--~get_metro_prices_by_state',
  input: {
    additionalProperties: false,
    type: 'object',
    properties: { state_code: STATE_CODE },
    required: ['state_code'],
  },
};

export const handler = async (input) => {
  const page = await statePage(input?.state_code);
  const metros = page.metros.map(({ name, grades, records }) => ({
    metro: name,
    regular: grades.regular?.current ?? null,
    mid_grade: grades.mid_grade?.current ?? null,
    premium: grades.premium?.current ?? null,
    diesel: grades.diesel?.current ?? null,
    grades,
    highest_recorded: records,
  }));
  return {
    state_code: page.state_code,
    state_name: page.state_name,
    as_of: page.as_of,
    metro_count: metros.length,
    metros,
  };
};
