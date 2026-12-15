import { statePage } from '../lib.mjs';

const STATE_CODE = {
  description: 'Two-letter US state code (e.g. TX, CA, NY, FL). All 50 states and DC are supported.',
  type: 'string',
};

export const endpoint = {
  id: 'aaa-gas-prices--~get_lowest_metro_prices',
  provider: 'aaa-gas-prices',
  name: 'Get lowest metro prices',
  description:
    'Returns metro areas within a state sorted by lowest regular gas price ascending. Useful for finding the cheapest metros within a state.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: 'aaa-gas-prices--~get_lowest_metro_prices',
  input: {
    additionalProperties: false,
    type: 'object',
    properties: { state_code: STATE_CODE },
    required: ['state_code'],
  },
};

export const handler = async (input) => {
  const page = await statePage(input?.state_code);
  const rows = page.metros.map(({ name, grades, records }) => ({
    metro: name,
    regular: grades.regular?.current ?? null,
    mid_grade: grades.mid_grade?.current ?? null,
    premium: grades.premium?.current ?? null,
    diesel: grades.diesel?.current ?? null,
    grades,
    highest_recorded: records,
  }));
  // Metros without a regular price cannot be ranked, so they go last in page order.
  const key = (row) => (row.regular == null ? Infinity : row.regular);
  const metros = rows.sort((a, b) => key(a) - key(b)).map((row, i) => ({ rank: i + 1, ...row }));
  return {
    state_code: page.state_code,
    state_name: page.state_name,
    as_of: page.as_of,
    metro_count: metros.length,
    metros,
  };
};
