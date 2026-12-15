import { delta, statePage } from '../lib.mjs';

const STATE_CODE = {
  description: 'Two-letter US state code (e.g. TX, CA, NY, FL). All 50 states and DC are supported.',
  type: 'string',
};

export const endpoint = {
  id: 'aaa-gas-prices--~get_price_change_by_metro',
  provider: 'aaa-gas-prices',
  name: 'Get price change by metro',
  description:
    'Returns price changes for all metro areas within a given state, showing the difference between current and historical prices for each fuel grade. Includes yesterday_change, week_ago_change, month_ago_change, and year_ago_change.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: 'aaa-gas-prices--~get_price_change_by_metro',
  input: {
    additionalProperties: false,
    type: 'object',
    properties: { state_code: STATE_CODE },
    required: ['state_code'],
  },
};

const changes = (grade) => ({
  yesterday_change: delta(grade?.current, grade?.yesterday),
  week_ago_change: delta(grade?.current, grade?.week_ago),
  month_ago_change: delta(grade?.current, grade?.month_ago),
  year_ago_change: delta(grade?.current, grade?.year_ago),
});

export const handler = async (input) => {
  const page = await statePage(input?.state_code);
  const metros = page.metros.map(({ name, grades }) => ({
    metro: name,
    regular: changes(grades.regular),
    mid_grade: changes(grades.mid_grade),
    premium: changes(grades.premium),
    diesel: changes(grades.diesel),
  }));
  return {
    state_code: page.state_code,
    state_name: page.state_name,
    as_of: page.as_of,
    metro_count: metros.length,
    metros,
  };
};
