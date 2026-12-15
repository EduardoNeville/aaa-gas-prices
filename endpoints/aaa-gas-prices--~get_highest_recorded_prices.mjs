import { nationalPage, statePage } from '../lib.mjs';

const INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    state_code: {
      type: 'string',
      description: 'Two-letter US state code (e.g. TX, CA). Omitting returns national highest recorded prices.',
    },
  },
};

export const endpoint = {
  id: 'aaa-gas-prices--~get_highest_recorded_prices',
  provider: 'aaa-gas-prices',
  name: 'Get record high prices',
  description: 'Returns all-time highest recorded average gas prices for a specific state or nationally. If no state_code is provided, returns national records. Results include fuel type, record price, and the date it was recorded.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: 'aaa-gas-prices--~get_highest_recorded_prices',
  input: INPUT,
};

export const handler = async (input) => {
  if (input?.state_code != null) {
    const page = await statePage(input.state_code);
    return {
      scope: 'state',
      state_code: page.state_code,
      state_name: page.state_name,
      records: page.records,
    };
  }
  const page = await nationalPage();
  return { scope: 'national', state_code: null, state_name: null, records: page.records };
};
