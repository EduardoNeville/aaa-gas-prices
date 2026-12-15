import { delta, statePage } from '../lib.mjs';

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

const GRADES = ['regular', 'mid_grade', 'premium', 'diesel'];
const PERIODS = {
  yesterday_change: 'yesterday',
  week_ago_change: 'week_ago',
  month_ago_change: 'month_ago',
  year_ago_change: 'year_ago',
};

export const endpoint = {
  id: 'aaa-gas-prices--~get_price_change_by_state',
  provider: 'aaa-gas-prices',
  name: 'Get price change by state',
  description: 'Returns the price change (delta) for a state between the current price and historical averages (day, week, month, year) for all fuel grades. Positive values indicate prices have risen; negative values indicate prices have fallen.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: 'aaa-gas-prices--~get_price_change_by_state',
  input: INPUT,
};

export const handler = async (input) => {
  const page = await statePage(input?.state_code);
  const changes = {};
  for (const grade of GRADES) {
    const g = page.grades[grade] ?? {};
    changes[grade] = Object.fromEntries(
      Object.entries(PERIODS).map(([key, past]) => [key, delta(g.current, g[past])]),
    );
  }
  return {
    state_code: page.state_code,
    state_name: page.state_name,
    as_of: page.as_of,
    changes,
  };
};
