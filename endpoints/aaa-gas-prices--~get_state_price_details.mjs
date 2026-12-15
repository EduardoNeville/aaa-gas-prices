import { statePage } from '../lib.mjs';

const INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    state_code: {
      type: 'string',
      description: 'Two-letter US state code (e.g. TX, CA, NY, FL). All 50 states and DC are supported.',
    },
  },
  required: ['state_code'],
};

// The record table only lists Regular Unleaded and Diesel; never invent the others.
const RECORDED = ['regular', 'diesel'];

export const endpoint = {
  id: 'aaa-gas-prices--~get_state_price_details',
  provider: 'aaa-gas-prices',
  name: 'Get state price detail',
  description: 'Returns detailed gas price data for a specific state including current prices for all fuel grades, historical averages (yesterday, week ago, month ago, year ago), and all-time highest recorded prices with their dates.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: 'aaa-gas-prices--~get_state_price_details',
  input: INPUT,
};

export const handler = async (input) => {
  const page = await statePage(input?.state_code);
  return {
    state_code: page.state_code,
    state_name: page.state_name,
    as_of: page.as_of,
    currency: 'USD',
    unit: 'USD per gallon',
    grades: page.grades,
    highest_recorded: page.records.filter((r) => RECORDED.includes(r.grade)),
  };
};
