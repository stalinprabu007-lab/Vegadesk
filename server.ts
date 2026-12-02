import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_DELTA_HOSTS = new Set([
  'api.india.delta.exchange',
  'api.delta.exchange',
  'cdn-ind.testnet.deltaex.org',
  'testnet-api.delta.exchange',
]);

function resolveDeltaBaseUrl(): string {
  const raw = process.env.DELTA_BASE_URL || 'https://api.india.delta.exchange';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' && ALLOWED_DELTA_HOSTS.has(parsed.hostname)) {
      return parsed.origin;
    }
  } catch {
    // fallback below
  }
  return 'https://api.india.delta.exchange';
}

const DELTA_BASE_URL = resolveDeltaBaseUrl();

interface SessionDeltaCreds {
  apiKey: string;
  apiSecret: string;
  updatedAt: number;
}

// In-memory per-user Delta API credentials (never persisted to disk or returned to client)
const sessionCreds = new Map<string, SessionDeltaCreds>();

interface FirebaseAppletConfig {
  apiKey?: string;
  projectId?: string;
}

let firebaseWebApiKey = '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
    firebaseWebApiKey = parsed.apiKey || '';
  }
} catch {
  firebaseWebApiKey = '';
}

async function verifyFirebaseBearerToken(req: Request): Promise<string | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const idToken = header.slice(7).trim();
  if (!idToken || idToken.length > 4096 || !firebaseWebApiKey) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as { users?: Array<{ localId?: string }> };
    return data.users?.[0]?.localId ?? null;
  } catch {
    return null;
  }
}

function getCredentialsForUser(uid: string | null): { apiKey: string; apiSecret: string; source: 'env' | 'session' } | null {
  if (uid && sessionCreds.has(uid)) {
    const c = sessionCreds.get(uid)!;
    return { apiKey: c.apiKey, apiSecret: c.apiSecret, source: 'session' };
  }
  const envKey = process.env.DELTA_API_KEY?.trim();
  const envSecret = process.env.DELTA_API_SECRET?.trim();
  if (envKey && envSecret) {
    return { apiKey: envKey, apiSecret: envSecret, source: 'env' };
  }
  return null;
}

function signDeltaRequest(
  method: string,
  requestPath: string,
  queryString: string,
  bodyString: string,
  apiSecret: string
): { timestamp: string; signature: string } {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const payload = `${method.toUpperCase()}${timestamp}${requestPath}${queryString}${bodyString}`;
  const signature = crypto.createHmac('sha256', apiSecret).update(payload).digest('hex');
  return { timestamp, signature };
}

async function deltaFetch(
  requestPath: string,
  queryString = '',
  creds?: { apiKey: string; apiSecret: string } | null,
  method = 'GET',
  bodyObj?: unknown
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const bodyString = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'VegaDesk/1.0',
  };
  if (bodyObj !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (creds) {
    const { timestamp, signature } = signDeltaRequest(
      method,
      requestPath,
      queryString,
      bodyString,
      creds.apiSecret
    );
    headers['api-key'] = creds.apiKey;
    headers['timestamp'] = timestamp;
    headers['signature'] = signature;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(`${DELTA_BASE_URL}${requestPath}${queryString}`, {
      method,
      headers,
      body: bodyObj !== undefined ? bodyString : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
    return { ok: res.ok, status: res.status, data: parsed };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      data: { error: err instanceof Error ? err.message : 'Upstream Delta API unreachable' },
    };
  } finally {
    clearTimeout(timeout);
  }
}

function generateFallbackCandles(asset: 'BTC' | 'ETH', resolution: string, limit: number) {
  const stepMap: Record<string, number> = {
    '1m': 60,
    '5m': 300,
    '15m': 900,
    '1h': 3600,
    '4h': 14400,
    '1d': 86400,
  };
  const step = stepMap[resolution] || 900;
  const nowSec = Math.floor(Date.now() / 1000);
  const alignedEnd = nowSec - (nowSec % step);
  const target = asset === 'BTC' ? 96400 : 3420;
  let price = target * 0.965;
  const result = [];
  for (let i = 0; i < limit; i++) {
    const time = alignedEnd - (limit - 1 - i) * step;
    const wave =
      Math.sin(i * 0.24) * 0.0055 +
      Math.cos(i * 0.09) * 0.0042 +
      Math.sin(i * 0.61) * 0.0021;
    const drift = (target - price) * 0.025;
    const open = price;
    const close = Math.max(10, open * (1 + wave) + drift);
    const wick = Math.abs(Math.sin(i * 1.13)) * 0.0045 + 0.0018;
    const high = Math.max(open, close) * (1 + wick);
    const low = Math.min(open, close) * (1 - wick * 0.9);
    const volume = Number(((asset === 'BTC' ? 180 : 1400) * (0.7 + Math.abs(Math.sin(i * 0.43)) * 1.8)).toFixed(2));
    result.push({
      time,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume,
    });
    price = close;
  }
  return result;
}

const app = express();
app.use(express.json({ limit: '100kb' }));

app.get('/api/delta/health', async (req: Request, res: Response) => {
  const uid = await verifyFirebaseBearerToken(req);
  const creds = getCredentialsForUser(uid);
  const probe = await deltaFetch('/v2/tickers/BTCUSD');
  const tickerResult = (probe.data as { result?: { mark_price?: string } })?.result;
  res.json({
    publicFeedLive: probe.ok && Boolean(tickerResult),
    deltaBaseUrl: DELTA_BASE_URL,
    credentialsConfigured: Boolean(creds),
    credentialSource: creds?.source ?? null,
    btcSpot: tickerResult?.mark_price ? Number(tickerResult.mark_price) : null,
  });
});

app.get('/api/delta/candles', async (req: Request, res: Response) => {
  const asset = req.query.asset === 'ETH' ? 'ETH' : 'BTC';
  const resolutionRaw = String(req.query.resolution || '15m');
  const allowedResolutions = new Set(['1m', '5m', '15m', '1h', '4h', '1d']);
  const resolution = allowedResolutions.has(resolutionRaw) ? resolutionRaw : '15m';
  const limit = Math.min(300, Math.max(40, Number(req.query.limit) || 140));

  const stepMap: Record<string, number> = {
    '1m': 60,
    '5m': 300,
    '15m': 900,
    '1h': 3600,
    '4h': 14400,
    '1d': 86400,
  };
  const end = Math.floor(Date.now() / 1000);
  const start = end - stepMap[resolution] * limit;
  const symbol = `${asset}USD`;

  const query = `?resolution=${encodeURIComponent(resolution)}&symbol=${encodeURIComponent(symbol)}&start=${start}&end=${end}`;
  const resp = await deltaFetch('/v2/history/candles', query);

  interface DeltaCandle {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume?: number;
  }

  const rawCandles = (resp.data as { result?: DeltaCandle[] })?.result;
  if (resp.ok && Array.isArray(rawCandles) && rawCandles.length >= 25) {
    const normalized = rawCandles
      .map((c) => ({
        time: Number(c.time),
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
        volume: Number(c.volume || 0),
      }))
      .sort((a, b) => a.time - b.time);

    res.json({ source: 'delta_live', asset, resolution, candles: normalized });
    return;
  }

  res.json({
    source: 'synthetic_fallback',
    asset,
    resolution,
    candles: generateFallbackCandles(asset, resolution, limit),
  });
});

app.get('/api/delta/options-chain', async (req: Request, res: Response) => {
  const asset = req.query.asset === 'ETH' ? 'ETH' : 'BTC';
  const spotSymbol = `${asset}USD`;

  const [spotResp, optionsResp] = await Promise.all([
    deltaFetch(`/v2/tickers/${spotSymbol}`),
    deltaFetch(
      '/v2/tickers',
      `?contract_types=call_options,put_options&underlying_asset_symbols=${asset}`
    ),
  ]);

  interface DeltaTicker {
    symbol?: string;
    product_id?: number;
    contract_type?: string;
    strike_price?: string;
    mark_price?: string;
    spot_price?: string;
    oi?: string;
    volume?: number;
    quotes?: {
      best_bid?: string;
      best_ask?: string;
      bid_iv?: string;
      ask_iv?: string;
    };
    greeks?: {
      delta?: string;
      gamma?: string;
      theta?: string;
      vega?: string;
      rho?: string;
    };
  }

  const spotResult = (spotResp.data as { result?: DeltaTicker })?.result;
  const spotPrice = spotResult?.mark_price
    ? Number(spotResult.mark_price)
    : asset === 'BTC'
      ? 96400
      : 3420;

  const rawOptions = (optionsResp.data as { result?: DeltaTicker[] })?.result;
  if (optionsResp.ok && Array.isArray(rawOptions) && rawOptions.length > 0) {
    const contracts = rawOptions
      .filter((t) => t.symbol && t.strike_price && (t.contract_type === 'call_options' || t.contract_type === 'put_options'))
      .map((t) => {
        const parts = (t.symbol || '').split('-');
        const rawDate = parts[3] || '';
        let expiry = '';
        if (rawDate.length === 6) {
          // DDMMYY on Delta Exchange
          const dd = rawDate.slice(0, 2);
          const mm = rawDate.slice(2, 4);
          const yy = rawDate.slice(4, 6);
          expiry = `20${yy}-${mm}-${dd}`;
        } else {
          expiry = new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 10);
        }

        const expMs = new Date(`${expiry}T08:00:00Z`).getTime();
        const daysToExpiry = Math.max(
          1,
          Math.round((expMs - Date.now()) / (86400 * 1000))
        );
        const markPrice = Number(t.mark_price || 0);
        const bid = Number(t.quotes?.best_bid || (markPrice * 0.985).toFixed(2));
        const ask = Number(t.quotes?.best_ask || (markPrice * 1.015).toFixed(2));
        const bidIv = Number(t.quotes?.bid_iv || 0);
        const askIv = Number(t.quotes?.ask_iv || 0);
        const rawIv = bidIv && askIv ? ((bidIv + askIv) / 2) * 100 : 56;
        const iv = rawIv > 300 ? rawIv / 100 : rawIv;

        return {
          symbol: t.symbol!,
          productId: t.product_id,
          asset,
          optionType: t.contract_type === 'call_options' ? ('CALL' as const) : ('PUT' as const),
          strike: Number(t.strike_price),
          expiry,
          daysToExpiry,
          bid: Number(Math.max(0.01, bid).toFixed(2)),
          ask: Number(Math.max(0.02, ask).toFixed(2)),
          markPrice: Number(Math.max(0.01, markPrice).toFixed(2)),
          iv: Number(Math.max(15, Math.min(250, iv)).toFixed(2)),
          openInterest: Math.round(Number(t.oi || 0)),
          volume24h: Math.round(Number(t.volume || 0)),
          greeks: {
            delta: Number(Number(t.greeks?.delta || 0).toFixed(4)),
            gamma: Number(Number(t.greeks?.gamma || 0).toFixed(6)),
            theta: Number(Number(t.greeks?.theta || 0).toFixed(2)),
            vega: Number(Number(t.greeks?.vega || 0).toFixed(2)),
            rho: Number(Number(t.greeks?.rho || 0).toFixed(2)),
          },
        };
      })
      .filter((c) => Number.isFinite(c.strike) && c.strike > 0)
      .sort((a, b) => a.daysToExpiry - b.daysToExpiry || a.strike - b.strike)
      .slice(0, 120);

    if (contracts.length > 0) {
      res.json({
        source: 'delta_live',
        asset,
        spotPrice,
        contracts,
      });
      return;
    }
  }

  res.json({
    source: 'synthetic_fallback',
    asset,
    spotPrice,
    contracts: [],
  });
});

app.post('/api/delta/credentials', async (req: Request, res: Response) => {
  const uid = await verifyFirebaseBearerToken(req);
  if (!uid) {
    res.status(401).json({ error: 'Sign in with Google before linking Delta API credentials.' });
    return;
  }
  const { apiKey, apiSecret } = (req.body || {}) as { apiKey?: unknown; apiSecret?: unknown };
  if (
    typeof apiKey !== 'string' ||
    typeof apiSecret !== 'string' ||
    apiKey.trim().length < 8 ||
    apiSecret.trim().length < 12 ||
    apiKey.length > 256 ||
    apiSecret.length > 256
  ) {
    res.status(400).json({ error: 'Invalid Delta Exchange API key or secret format.' });
    return;
  }

  const trimmedKey = apiKey.trim();
  const trimmedSecret = apiSecret.trim();

  // Verify credentials immediately against Delta wallet balances
  const verifyResp = await deltaFetch('/v2/wallet/balances', '', {
    apiKey: trimmedKey,
    apiSecret: trimmedSecret,
  });

  if (!verifyResp.ok) {
    res.status(400).json({
      error: 'Delta Exchange rejected these API credentials. Check key permissions or environment.',
      detail: verifyResp.data,
    });
    return;
  }

  sessionCreds.set(uid, {
    apiKey: trimmedKey,
    apiSecret: trimmedSecret,
    updatedAt: Date.now(),
  });

  res.json({
    connected: true,
    maskedKey: `${trimmedKey.slice(0, 4)}...${trimmedKey.slice(-4)}`,
  });
});

app.delete('/api/delta/credentials', async (req: Request, res: Response) => {
  const uid = await verifyFirebaseBearerToken(req);
  if (!uid) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  sessionCreds.delete(uid);
  res.json({ connected: false });
});

app.get('/api/delta/portfolio', async (req: Request, res: Response) => {
  const uid = await verifyFirebaseBearerToken(req);
  const creds = getCredentialsForUser(uid);
  if (!creds) {
    res.json({ configured: false, balances: [], positions: [], orders: [] });
    return;
  }

  const [balResp, posResp, ordResp] = await Promise.all([
    deltaFetch('/v2/wallet/balances', '', creds),
    deltaFetch('/v2/positions/margined', '', creds),
    deltaFetch('/v2/orders', '?state=open', creds),
  ]);

  res.json({
    configured: true,
    balances: (balResp.data as { result?: unknown[] })?.result ?? [],
    positions: (posResp.data as { result?: unknown[] })?.result ?? [],
    orders: (ordResp.data as { result?: unknown[] })?.result ?? [],
  });
});

app.post('/api/delta/order', async (req: Request, res: Response) => {
  const uid = await verifyFirebaseBearerToken(req);
  const creds = getCredentialsForUser(uid);
  const body = (req.body || {}) as {
    productId?: unknown;
    symbol?: unknown;
    side?: unknown;
    size?: unknown;
    orderType?: unknown;
    limitPrice?: unknown;
  };

  if (body.side !== 'buy' && body.side !== 'sell') {
    res.status(400).json({ error: 'Invalid order side.' });
    return;
  }
  const size = Number(body.size);
  if (!Number.isFinite(size) || size <= 0 || size > 10000) {
    res.status(400).json({ error: 'Invalid order size.' });
    return;
  }

  if (!creds) {
    res.status(400).json({
      error: 'Delta Exchange API credentials are not configured for live routing. Switch to Paper mode or link your Delta API key.',
    });
    return;
  }

  if (!body.productId || !Number.isInteger(Number(body.productId))) {
    res.status(400).json({ error: 'A valid Delta productId is required for live execution.' });
    return;
  }

  const orderPayload: Record<string, unknown> = {
    product_id: Number(body.productId),
    size: Math.round(size),
    side: body.side,
    order_type: body.orderType === 'market_order' ? 'market_order' : 'limit_order',
  };
  if (orderPayload.order_type === 'limit_order') {
    const limitPrice = Number(body.limitPrice);
    if (!Number.isFinite(limitPrice) || limitPrice <= 0) {
      res.status(400).json({ error: 'Valid limitPrice required for limit orders.' });
      return;
    }
    orderPayload.limit_price = String(limitPrice);
  }

  const resp = await deltaFetch('/v2/orders', '', creds, 'POST', orderPayload);
  if (!resp.ok) {
    res.status(resp.status).json({ error: 'Delta Exchange order placement failed', detail: resp.data });
    return;
  }

  res.json({ success: true, order: (resp.data as { result?: unknown })?.result ?? resp.data });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VegaDesk server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
