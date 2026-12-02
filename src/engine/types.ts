export type AssetSymbol = 'BTC' | 'ETH';
export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';
export type OptionType = 'CALL' | 'PUT';
export type StrategyOptionStructure = 'CALL' | 'PUT' | 'STRADDLE' | 'IRON_CONDOR';
export type IndicatorTemplate = 'RSI_EMA' | 'BOLLINGER_IV' | 'MACD_MOMENTUM' | 'DELTA_STRADDLE';
export type OrderSide = 'BUY' | 'SELL';
export type StrategyStatus = 'ACTIVE' | 'PAUSED' | 'HALTED';
export type TradeStatus = 'OPEN' | 'CLOSED' | 'CANCELLED';
export type TradeSource = 'MANUAL' | 'ALGO' | 'DELTA_API';
export type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';
export type AlertRuleType =
  | 'DAILY_LOSS'
  | 'DELTA_CAP'
  | 'VEGA_CAP'
  | 'MARGIN_WARN'
  | 'IV_SPIKE'
  | 'KILL_SWITCH';

export type DashboardWidgetId =
  | 'equity_curve'
  | 'active_strategies'
  | 'risk_guardrails'
  | 'open_positions'
  | 'recent_trades'
  | 'portfolio_greeks';

export interface Candle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OptionGreeks {
  delta: number;
  gamma: number;
  theta: number; // daily theta
  vega: number;  // per 1% IV move
  rho: number;
}

export interface OptionContract {
  symbol: string;
  productId?: number;
  asset: AssetSymbol;
  optionType: OptionType;
  strike: number;
  expiry: string; // YYYY-MM-DD
  daysToExpiry: number;
  bid: number;
  ask: number;
  markPrice: number;
  iv: number; // percentage e.g. 58.4
  openInterest: number;
  volume24h: number;
  greeks: OptionGreeks;
}

export interface StrategyConfig {
  id: string;
  ownerId: string;
  name: string;
  asset: AssetSymbol;
  timeframe: Timeframe;
  indicatorType: IndicatorTemplate;
  optionType: StrategyOptionStructure;
  targetDelta: number;
  lotSize: number;
  stopLossPct: number;
  takeProfitPct: number;
  rsiPeriod: number;
  rsiOversold: number;
  rsiOverbought: number;
  emaFast: number;
  emaSlow: number;
  status: StrategyStatus;
  signalsCount: number;
  lastSignal: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface TradeRecord {
  id: string;
  ownerId: string;
  symbol: string;
  asset: AssetSymbol;
  optionType: OptionType;
  side: OrderSide;
  strike: number;
  expiry: string;
  qty: number;
  entryPrice: number;
  exitPrice: number;
  pnlUsd: number;
  feeUsd: number;
  delta: number;
  iv: number;
  source: TradeSource;
  strategyName: string;
  status: TradeStatus;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface RiskConfig {
  maxDailyLossUsd: number;
  maxDeltaExposure: number;
  maxVegaExposure: number;
  marginWarnPct: number;
  killSwitchActive: boolean;
}

export interface RiskAlertRecord {
  id: string;
  ownerId: string;
  severity: AlertSeverity;
  ruleType: AlertRuleType;
  message: string;
  metricValue: number;
  thresholdValue: number;
  acknowledged: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface BacktestConfig {
  strategyName: string;
  asset: AssetSymbol;
  timeframe: Exclude<Timeframe, '1m'>;
  indicatorType: IndicatorTemplate;
  optionType: StrategyOptionStructure;
  initialCapital: number;
  lotSize: number;
  targetDelta: number;
  stopLossPct: number;
  takeProfitPct: number;
  rsiPeriod: number;
  rsiOversold: number;
  rsiOverbought: number;
  emaFast: number;
  emaSlow: number;
  feeBps: number;
  slippageBps: number;
}

export interface BacktestTrade {
  id: string;
  entryTime: number;
  exitTime: number;
  symbol: string;
  side: OrderSide;
  optionType: OptionType;
  strike: number;
  entryPrice: number;
  exitPrice: number;
  qty: number;
  pnlUsd: number;
  feeUsd: number;
  returnPct: number;
  exitReason: 'TAKE_PROFIT' | 'STOP_LOSS' | 'SIGNAL_EXIT' | 'END_OF_TEST';
}

export interface EquityPoint {
  time: number;
  equity: number;
  drawdownPct: number;
}

export interface BacktestResult {
  id: string;
  config: BacktestConfig;
  finalEquity: number;
  netReturnPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdownPct: number;
  winRatePct: number;
  profitFactor: number;
  expectancyUsd: number;
  totalTrades: number;
  totalFeesUsd: number;
  equityCurve: EquityPoint[];
  trades: BacktestTrade[];
  createdAtMs: number;
}

export interface PayoffPoint {
  spot: number;
  pnlUsd: number;
}

export interface PortfolioGreeksSummary {
  netDelta: number;
  netGamma: number;
  netTheta: number;
  netVega: number;
  notionalExposureUsd: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
  marginUtilizationPct: number;
}
