import type {
  BacktestConfig,
  ExecutionAdapter,
  RobinhoodDryRunOrder,
  RobinhoodDryRunPayload,
  RobinhoodMcpToolSchema,
  SignalOutput,
  UniverseDataset,
} from '../types/strategy';

export const ROBINHOOD_MCP_TOOL_SCHEMAS: RobinhoodMcpToolSchema[] = [
  {
    toolName: 'get_portfolio_positions',
    description:
      'Retrieve current equity positions and settled cash balance from the connected Robinhood brokerage account.',
    inputSchema: {
      type: 'object',
      properties: {
        account_mode: {
          type: 'string',
          enum: ['dry_run', 'paper', 'live'],
          description: 'Execution environment mode; Strategy Finder emits dry_run only.',
        },
      },
      required: ['account_mode'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        cash_available_usd: { type: 'number' },
        positions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              symbol: { type: 'string' },
              quantity: { type: 'number' },
              market_value_usd: { type: 'number' },
            },
            required: ['symbol', 'quantity', 'market_value_usd'],
          },
        },
      },
      required: ['cash_available_usd', 'positions'],
    },
  },
  {
    toolName: 'get_quote',
    description:
      'Fetch latest reference market quote for a symbol prior to fractional order sizing.',
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'US equity or ETF ticker symbol.' },
        as_of_date: {
          type: 'string',
          format: 'date',
          description: 'ISO YYYY-MM-DD valuation date.',
        },
      },
      required: ['symbol'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        last_trade_price: { type: 'number' },
        bid_price: { type: 'number' },
        ask_price: { type: 'number' },
        timestamp: { type: 'string' },
      },
      required: ['symbol', 'last_trade_price'],
    },
  },
  {
    toolName: 'place_fractional_order',
    description:
      'Submit or dry-run a dollar-notional fractional share market order for an equity or ETF.',
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        side: { type: 'string', enum: ['buy', 'sell'] },
        position_effect: {
          type: 'string',
          enum: ['long', 'short_simulated'],
        },
        order_type: { type: 'string', enum: ['market'] },
        time_in_force: { type: 'string', enum: ['gfd'] },
        notional_usd: { type: 'number', minimum: 0.01 },
        estimated_shares: { type: 'number', minimum: 0.000001 },
        dry_run: { type: 'boolean', const: true },
      },
      required: [
        'symbol',
        'side',
        'position_effect',
        'order_type',
        'time_in_force',
        'notional_usd',
        'dry_run',
      ],
    },
    outputSchema: {
      type: 'object',
      properties: {
        order_id: { type: 'string' },
        status: { type: 'string', enum: ['dry_run_validated', 'queued', 'rejected'] },
        symbol: { type: 'string' },
        notional_usd: { type: 'number' },
        estimated_shares: { type: 'number' },
      },
      required: ['order_id', 'status', 'symbol', 'notional_usd'],
    },
  },
];

function getLatestCloseUpToDate(
  dataset: UniverseDataset,
  symbol: string,
  asOfDate: string
): number | undefined {
  const bars = dataset.series[symbol];
  if (!bars || bars.length === 0) return undefined;

  let lo = 0;
  let hi = bars.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (bars[mid].date <= asOfDate) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (idx < 0) return undefined;
  const close = bars[idx].close;
  return Number.isFinite(close) && close > 0 ? close : undefined;
}

export class RobinhoodMcpAdapter
  implements ExecutionAdapter<RobinhoodDryRunPayload>
{
  readonly name = 'RobinhoodMcpAdapter';

  execute(
    dataset: UniverseDataset,
    signals: SignalOutput,
    config: BacktestConfig
  ): RobinhoodDryRunPayload {
    const snapshot = signals.latestSnapshot;
    const asOfDate = snapshot.date;
    const portfolioCapitalUsd =
      config.initialCapital > 0 ? config.initialCapital : 100000;

    const orders: RobinhoodDryRunOrder[] = [];
    const sortedEntries = Object.entries(snapshot.weights).sort((a, b) =>
      a[0].localeCompare(b[0])
    );

    let grossAllocatedWeight = 0;

    for (const [symbol, targetWeight] of sortedEntries) {
      if (!Number.isFinite(targetWeight) || Math.abs(targetWeight) <= 1e-6) {
        continue;
      }

      const referencePrice = getLatestCloseUpToDate(dataset, symbol, asOfDate);
      if (referencePrice === undefined || referencePrice <= 0) {
        continue;
      }

      const absWeight = Math.abs(targetWeight);
      grossAllocatedWeight += absWeight;

      const rawNotional = absWeight * portfolioCapitalUsd;
      const notionalUsd = Number(rawNotional.toFixed(2));
      const estimatedShares = Number((rawNotional / referencePrice).toFixed(6));
      const isLong = targetWeight > 0;

      orders.push({
        symbol,
        side: isLong ? 'buy' : 'sell',
        positionEffect: isLong ? 'long' : 'short_simulated',
        orderType: 'market',
        timeInForce: 'gfd',
        targetWeight: Number(targetWeight.toFixed(6)),
        notionalUsd,
        estimatedShares,
        referencePrice: Number(referencePrice.toFixed(4)),
        dryRunOnly: true,
      });
    }

    const cashWeight = Number(
      Math.max(0, Math.min(1, 1 - grossAllocatedWeight)).toFixed(6)
    );
    const cashReserveUsd = Number((cashWeight * portfolioCapitalUsd).toFixed(2));

    const mcpToolCalls: RobinhoodDryRunPayload['mcpToolCalls'] = [
      {
        toolName: 'get_portfolio_positions',
        arguments: { account_mode: 'dry_run' },
      },
      ...orders.map((order) => ({
        toolName: 'get_quote',
        arguments: {
          symbol: order.symbol,
          as_of_date: asOfDate,
        },
      })),
      ...orders.map((order) => ({
        toolName: 'place_fractional_order',
        arguments: {
          symbol: order.symbol,
          side: order.side,
          position_effect: order.positionEffect,
          order_type: order.orderType,
          time_in_force: order.timeInForce,
          notional_usd: order.notionalUsd,
          estimated_shares: order.estimatedShares,
          dry_run: true,
        },
      })),
    ];

    return {
      adapter: 'RobinhoodMcpAdapter',
      mode: 'DRY_RUN',
      generatedAt: new Date().toISOString(),
      strategyId: config.strategy.id,
      strategyName: config.strategy.name,
      asOfDate,
      portfolioCapitalUsd,
      cashReserveUsd,
      cashWeight,
      orders,
      mcpToolCalls,
    };
  }
}
