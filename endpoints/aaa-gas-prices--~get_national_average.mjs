// National AAA averages for all five grades, five periods each (one origin request).
import { nationalPage } from '../lib.mjs';

const id = 'aaa-gas-prices--~get_national_average';

export const endpoint = {
  id,
  provider: 'aaa-gas-prices',
  name: 'Get national average',
  description:
    "Returns today's AAA national average gas price for all fuel grades (Regular, Mid-Grade, Premium, Diesel) with historical comparisons to yesterday, one week ago, one month ago, and one year ago. Includes the date the prices were recorded.",
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: id,
  input: {
    type: 'object',
    properties: {},
    required: [],
    additionalProperties: true,
  },
};

export const handler = async () => {
  const { as_of, grades } = await nationalPage();
  return { as_of, currency: 'USD', unit: 'USD per gallon', grades };
};
