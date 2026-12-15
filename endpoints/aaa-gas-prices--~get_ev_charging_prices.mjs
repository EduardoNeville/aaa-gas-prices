// National and per-state EV charging cost per kWh plus charger counts (one origin request).
import { evChargingPage } from '../lib.mjs';

export const endpoint = {
  id: 'aaa-gas-prices--~get_ev_charging_prices',
  provider: 'aaa-gas-prices',
  name: 'Get EV charging prices',
  description:
    'Returns national and per-state EV charging price data including cost per kWh and total charger counts for each state. Data sourced from a public Google Sheets dataset maintained by AAA.',
  price_micros: 0,
  category: 'automotive',
  tags: ['free', 'no-markup', 'data'],
  handler: 'aaa-gas-prices--~get_ev_charging_prices',
  input: {
    type: 'object',
    properties: {},
    required: [],
    additionalProperties: true,
  },
};

export const handler = async () => {
  const { national_cost_per_kwh, states } = await evChargingPage();
  // The page publishes no date for this table, so no as_of is invented.
  return {
    national_cost_per_kwh,
    currency: 'USD',
    unit: 'USD per kWh',
    count: states.length,
    states: [...states].sort((a, b) => a.state_name.localeCompare(b.state_name)),
  };
};
