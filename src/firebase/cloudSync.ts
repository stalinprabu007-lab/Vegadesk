import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { Unsubscribe } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './config';
import { DEFAULT_DASHBOARD_LAYOUT, DEFAULT_RISK_CONFIG } from '../engine/seedData';
import type {
  BacktestResult,
  DashboardWidgetId,
  RiskAlertRecord,
  RiskConfig,
  StrategyConfig,
  TradeRecord,
} from '../engine/types';

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  email?: string;
  theme: 'dark' | 'light';
  executionMode: 'paper' | 'delta_live';
  dashboardLayout: DashboardWidgetId[];
  riskConfig: RiskConfig;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return cleaned || `id-${Date.now()}`;
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

export async function ensureCloudUserProfile(
  uid: string,
  displayName: string,
  email: string | null
): Promise<CloudUserProfile> {
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid,
        displayName: String(data.displayName || displayName || 'Trader').slice(0, 100),
        email: data.email ? String(data.email) : undefined,
        theme: data.theme === 'light' ? 'light' : 'dark',
        executionMode: data.executionMode === 'delta_live' ? 'delta_live' : 'paper',
        dashboardLayout: Array.isArray(data.dashboardLayout) && data.dashboardLayout.length > 0
          ? (data.dashboardLayout.slice(0, 12) as DashboardWidgetId[])
          : DEFAULT_DASHBOARD_LAYOUT,
        riskConfig: data.riskConfig
          ? (data.riskConfig as RiskConfig)
          : DEFAULT_RISK_CONFIG,
      };
    }

    const payload: Record<string, unknown> = {
      uid,
      displayName: (displayName || 'Trader').slice(0, 100),
      theme: 'dark',
      executionMode: 'paper',
      dashboardLayout: DEFAULT_DASHBOARD_LAYOUT,
      riskConfig: DEFAULT_RISK_CONFIG,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (email) payload.email = email.slice(0, 160);

    await setDoc(ref, payload);
    return {
      uid,
      displayName: (displayName || 'Trader').slice(0, 100),
      email: email || undefined,
      theme: 'dark',
      executionMode: 'paper',
      dashboardLayout: DEFAULT_DASHBOARD_LAYOUT,
      riskConfig: DEFAULT_RISK_CONFIG,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function updateCloudUserPrefs(
  uid: string,
  patch: Partial<Pick<CloudUserProfile, 'theme' | 'executionMode' | 'dashboardLayout' | 'riskConfig'>>
): Promise<void> {
  const ref = doc(db, 'users', uid);
  const safePatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.theme) safePatch.theme = patch.theme;
  if (patch.executionMode) safePatch.executionMode = patch.executionMode;
  if (patch.dashboardLayout) safePatch.dashboardLayout = patch.dashboardLayout.slice(0, 12);
  if (patch.riskConfig) safePatch.riskConfig = patch.riskConfig;

  try {
    await updateDoc(ref, safePatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export function subscribeUserStrategies(
  uid: string,
  onData: (items: StrategyConfig[]) => void
): Unsubscribe {
  const q = query(collection(db, 'strategies'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list: StrategyConfig[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          ownerId: String(data.ownerId),
          name: String(data.name),
          asset: data.asset === 'ETH' ? 'ETH' : 'BTC',
          timeframe: data.timeframe,
          indicatorType: data.indicatorType,
          optionType: data.optionType,
          targetDelta: Number(data.targetDelta),
          lotSize: Number(data.lotSize),
          stopLossPct: Number(data.stopLossPct),
          takeProfitPct: Number(data.takeProfitPct),
          rsiPeriod: Number(data.rsiPeriod),
          rsiOversold: Number(data.rsiOversold),
          rsiOverbought: Number(data.rsiOverbought),
          emaFast: Number(data.emaFast),
          emaSlow: Number(data.emaSlow),
          status: data.status,
          signalsCount: Number(data.signalsCount || 0),
          lastSignal: String(data.lastSignal || ''),
          createdAtMs: tsToMs(data.createdAt),
          updatedAtMs: tsToMs(data.updatedAt),
        };
      });
      onData(list.sort((a, b) => b.updatedAtMs - a.updatedAtMs));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'strategies')
  );
}

export async function saveCloudStrategy(uid: string, strategy: StrategyConfig): Promise<void> {
  const id = sanitizeId(strategy.id);
  const ref = doc(db, 'strategies', id);
  try {
    await setDoc(ref, {
      id,
      ownerId: uid,
      name: strategy.name.slice(0, 80),
      asset: strategy.asset,
      timeframe: strategy.timeframe,
      indicatorType: strategy.indicatorType,
      optionType: strategy.optionType,
      targetDelta: Math.min(0.95, Math.max(0.05, strategy.targetDelta)),
      lotSize: Math.min(1000, Math.max(1, strategy.lotSize)),
      stopLossPct: Math.min(100, Math.max(1, strategy.stopLossPct)),
      takeProfitPct: Math.min(500, Math.max(1, strategy.takeProfitPct)),
      rsiPeriod: Math.min(50, Math.max(2, strategy.rsiPeriod)),
      rsiOversold: Math.min(50, Math.max(5, strategy.rsiOversold)),
      rsiOverbought: Math.min(95, Math.max(50, strategy.rsiOverbought)),
      emaFast: Math.min(100, Math.max(2, strategy.emaFast)),
      emaSlow: Math.min(250, Math.max(5, strategy.emaSlow)),
      status: strategy.status,
      signalsCount: Math.max(0, strategy.signalsCount),
      lastSignal: strategy.lastSignal.slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `strategies/${id}`);
  }
}

export async function updateCloudStrategyStatus(
  strategyId: string,
  status: StrategyConfig['status']
): Promise<void> {
  const id = sanitizeId(strategyId);
  try {
    await updateDoc(doc(db, 'strategies', id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `strategies/${id}`);
  }
}

export async function deleteCloudStrategy(strategyId: string): Promise<void> {
  const id = sanitizeId(strategyId);
  try {
    await deleteDoc(doc(db, 'strategies', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `strategies/${id}`);
  }
}

export function subscribeUserTrades(
  uid: string,
  onData: (items: TradeRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'trades'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list: TradeRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          ownerId: String(data.ownerId),
          symbol: String(data.symbol),
          asset: data.asset === 'ETH' ? 'ETH' : 'BTC',
          optionType: data.optionType === 'PUT' ? 'PUT' : 'CALL',
          side: data.side === 'SELL' ? 'SELL' : 'BUY',
          strike: Number(data.strike),
          expiry: String(data.expiry),
          qty: Number(data.qty),
          entryPrice: Number(data.entryPrice),
          exitPrice: Number(data.exitPrice),
          pnlUsd: Number(data.pnlUsd),
          feeUsd: Number(data.feeUsd),
          delta: Number(data.delta),
          iv: Number(data.iv),
          source: data.source,
          strategyName: String(data.strategyName),
          status: data.status,
          createdAtMs: tsToMs(data.createdAt),
          updatedAtMs: tsToMs(data.updatedAt),
        };
      });
      onData(list.sort((a, b) => b.createdAtMs - a.createdAtMs));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'trades')
  );
}

export async function saveCloudTrade(uid: string, trade: TradeRecord): Promise<void> {
  const id = sanitizeId(trade.id);
  try {
    await setDoc(doc(db, 'trades', id), {
      id,
      ownerId: uid,
      symbol: trade.symbol.slice(0, 64),
      asset: trade.asset,
      optionType: trade.optionType,
      side: trade.side,
      strike: Math.max(1, trade.strike),
      expiry: trade.expiry.slice(0, 32),
      qty: Math.min(10000, Math.max(0.001, trade.qty)),
      entryPrice: Math.max(0, trade.entryPrice),
      exitPrice: Math.max(0, trade.exitPrice),
      pnlUsd: trade.pnlUsd,
      feeUsd: Math.max(0, trade.feeUsd),
      delta: Math.min(1, Math.max(-1, trade.delta)),
      iv: Math.min(500, Math.max(0, trade.iv)),
      source: trade.source,
      strategyName: trade.strategyName.slice(0, 80),
      status: trade.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trades/${id}`);
  }
}

export async function closeCloudTrade(
  tradeId: string,
  exitPrice: number,
  pnlUsd: number,
  feeUsd: number
): Promise<void> {
  const id = sanitizeId(tradeId);
  try {
    await updateDoc(doc(db, 'trades', id), {
      exitPrice: Math.max(0, exitPrice),
      pnlUsd,
      feeUsd: Math.max(0, feeUsd),
      status: 'CLOSED',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trades/${id}`);
  }
}

export function subscribeUserAlerts(
  uid: string,
  onData: (items: RiskAlertRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'alerts'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list: RiskAlertRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          ownerId: String(data.ownerId),
          severity: data.severity,
          ruleType: data.ruleType,
          message: String(data.message),
          metricValue: Number(data.metricValue),
          thresholdValue: Number(data.thresholdValue),
          acknowledged: Boolean(data.acknowledged),
          createdAtMs: tsToMs(data.createdAt),
          updatedAtMs: tsToMs(data.updatedAt),
        };
      });
      onData(list.sort((a, b) => b.createdAtMs - a.createdAtMs));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'alerts')
  );
}

export async function saveCloudAlert(uid: string, alert: RiskAlertRecord): Promise<void> {
  const id = sanitizeId(alert.id);
  try {
    await setDoc(doc(db, 'alerts', id), {
      id,
      ownerId: uid,
      severity: alert.severity,
      ruleType: alert.ruleType,
      message: alert.message.slice(0, 240),
      metricValue: alert.metricValue,
      thresholdValue: alert.thresholdValue,
      acknowledged: alert.acknowledged,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `alerts/${id}`);
  }
}

export async function acknowledgeCloudAlert(alertId: string): Promise<void> {
  const id = sanitizeId(alertId);
  try {
    await updateDoc(doc(db, 'alerts', id), {
      acknowledged: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `alerts/${id}`);
  }
}

export interface SavedBacktestSummary {
  id: string;
  strategyName: string;
  asset: 'BTC' | 'ETH';
  timeframe: string;
  initialCapital: number;
  finalEquity: number;
  netReturnPct: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  winRatePct: number;
  profitFactor: number;
  totalTrades: number;
  createdAtMs: number;
}

export function subscribeUserBacktests(
  uid: string,
  onData: (items: SavedBacktestSummary[]) => void
): Unsubscribe {
  const q = query(collection(db, 'backtests'), where('ownerId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list: SavedBacktestSummary[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id),
          strategyName: String(data.strategyName),
          asset: data.asset === 'ETH' ? 'ETH' : 'BTC',
          timeframe: String(data.timeframe),
          initialCapital: Number(data.initialCapital),
          finalEquity: Number(data.finalEquity),
          netReturnPct: Number(data.netReturnPct),
          sharpeRatio: Number(data.sharpeRatio),
          maxDrawdownPct: Number(data.maxDrawdownPct),
          winRatePct: Number(data.winRatePct),
          profitFactor: Number(data.profitFactor),
          totalTrades: Number(data.totalTrades),
          createdAtMs: tsToMs(data.createdAt),
        };
      });
      onData(list.sort((a, b) => b.createdAtMs - a.createdAtMs));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'backtests')
  );
}

export async function saveCloudBacktest(uid: string, result: BacktestResult): Promise<void> {
  const id = sanitizeId(result.id);
  try {
    await setDoc(doc(db, 'backtests', id), {
      id,
      ownerId: uid,
      strategyName: result.config.strategyName.slice(0, 80),
      asset: result.config.asset,
      timeframe: result.config.timeframe,
      initialCapital: result.config.initialCapital,
      finalEquity: result.finalEquity,
      netReturnPct: result.netReturnPct,
      sharpeRatio: result.sharpeRatio,
      maxDrawdownPct: result.maxDrawdownPct,
      winRatePct: result.winRatePct,
      profitFactor: result.profitFactor,
      totalTrades: result.totalTrades,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `backtests/${id}`);
  }
}
