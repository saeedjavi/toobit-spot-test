import { EventEmitter } from "node:events";
import { performance } from "node:perf_hooks";
import WebSocket from "ws";

// --------------------------------------------------
// Configuration
// --------------------------------------------------

const REST_URL = "https://api.toobit.com";
const WS_URL = "wss://stream.toobit.com/quote/ws/v1";

const RECONNECT_DELAY = 3000;
const HEARTBEAT_INTERVAL = 30000;
const RECENT_TRADES_LIMIT = 100;

// --------------------------------------------------
// Types
// --------------------------------------------------

export interface SymbolInfo {
  symbol: string;
  symbolName: string;
  status: string;
  baseAsset: string;
  quoteAsset: string;
  baseAssetPrecision: string;
  quotePrecision: string;
  filters: Array<Record<string, unknown>>;
}

export interface Trade {
  id: string;
  symbol: string;
  price: string;
  quantity: string;
  timestamp: number;
  receivedAt: number;
  side: "BUY" | "SELL";
}

export interface OrderBookLevel {
  price: string;
  quantity: string;
}

export interface OrderBook {
  symbol: string;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  exchangeTime: number;
  receivedAt: number;
}

export interface Ticker {
  symbol: string;
  lastPrice: string;
  openPrice: string;
  highPrice: string;
  lowPrice: string;
  baseVolume: string;
  quoteVolume: string;
  exchangeTime: number;
  receivedAt: number;
}

export interface ConnectionStatus {
  restConnected: boolean;
  websocketConnected: boolean;
  reconnecting: boolean;
  healthy: boolean;
  lastMessageAt: number | null;
  lastRestLatencyMs: number | null;
}

// --------------------------------------------------
// Raw API Types
// --------------------------------------------------

interface ServerTimeResponse {
  serverTime: number | string;
}

interface ExchangeInfoResponse {
  symbols: SymbolInfo[];
}

interface DepthResponse {
  t: number;
  b: string[][];
  a: string[][];
}

interface WsMessage {
  topic?: string;
  symbol?: string;
  data?: unknown;
  pong?: number;
}

// --------------------------------------------------
// Market Data Service
// --------------------------------------------------

export class MarketDataService extends EventEmitter {
  private readonly symbol: string;

  private ws: WebSocket | null = null;

  private stopped = false;
  private reconnecting = false;

  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  private restConnected = false;
  private websocketConnected = false;

  private lastMessageAt: number | null = null;
  private lastRestLatencyMs: number | null = null;

  private serverTime: number | null = null;

  private symbolInfo: SymbolInfo | null = null;
  private ticker: Ticker | null = null;
  private orderBook: OrderBook | null = null;

  private recentTrades: Trade[] = [];

  constructor(symbol = "ETHUSDT") {
    super();
    this.symbol = symbol;
  }

  // ------------------------------------------------
  // REST Request
  // ------------------------------------------------

  private async request<T>(
    path: string,
    params: Record<string, string> = {},
  ): Promise<T> {
    const url = new URL(path, REST_URL);

    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }

    const startedAt = performance.now();

    const response = await fetch(url);

    this.lastRestLatencyMs = performance.now() - startedAt;

    if (!response.ok) {
      throw new Error(`REST Error ${response.status}: ${path}`);
    }

    return (await response.json()) as T;
  }

  // ------------------------------------------------
  // REST APIs
  // ------------------------------------------------

  async getServerTime(): Promise<number> {
    const result = await this.request<ServerTimeResponse>("/api/v1/time");

    this.serverTime = Number(result.serverTime);

    return this.serverTime;
  }

  async getSymbolInfo(symbol = this.symbol): Promise<SymbolInfo> {
    const result = await this.request<ExchangeInfoResponse>(
      "/api/v1/exchangeInfo",
    );

    const info = result.symbols.find((item) => item.symbol === symbol);

    if (!info) {
      throw new Error(`Symbol ${symbol} was not found`);
    }

    this.symbolInfo = info;

    return info;
  }

  private async loadInitialOrderBook(): Promise<OrderBook> {
    const result = await this.request<DepthResponse>("/quote/v1/depth", {
      symbol: this.symbol,
      limit: "5",
    });

    const book = this.normalizeOrderBook(result);

    this.orderBook = book;

    return book;
  }

  // ------------------------------------------------
  // Public Market Data API
  // ------------------------------------------------

  getLatestPrice(symbol = this.symbol): Ticker | null {
    if (symbol !== this.symbol) return null;

    return this.ticker;
  }

  getBestBidAsk(symbol = this.symbol) {
    if (symbol !== this.symbol || !this.orderBook) {
      return null;
    }

    const bid = this.orderBook.bids[0];
    const ask = this.orderBook.asks[0];

    if (!bid || !ask) return null;

    return {
      bidPrice: bid.price,
      bidQuantity: bid.quantity,
      askPrice: ask.price,
      askQuantity: ask.quantity,
      spread: (Number(ask.price) - Number(bid.price)).toFixed(8),
    };
  }

  getOrderBook(symbol = this.symbol): OrderBook | null {
    if (symbol !== this.symbol) return null;

    return this.orderBook;
  }

  getRecentTrades(symbol = this.symbol): Trade[] {
    if (symbol !== this.symbol) return [];

    return [...this.recentTrades];
  }

  getConnectionStatus(): ConnectionStatus {
    const now = Date.now();

    const messageIsFresh =
      this.lastMessageAt !== null && now - this.lastMessageAt < 10000;

    return {
      restConnected: this.restConnected,
      websocketConnected: this.websocketConnected,
      reconnecting: this.reconnecting,
      healthy: this.restConnected && this.websocketConnected && messageIsFresh,
      lastMessageAt: this.lastMessageAt,
      lastRestLatencyMs: this.lastRestLatencyMs,
    };
  }

  // ------------------------------------------------
  // Start / Stop
  // ------------------------------------------------

  async connect(): Promise<void> {
    this.stopped = false;

    console.log("\nInitializing REST APIs...");

    const results = await Promise.allSettled([
      this.getServerTime(),
      this.getSymbolInfo(),
      this.loadInitialOrderBook(),
    ]);

    const labels = ["Server Time", "Exchange Info", "Initial Order Book"];

    results.forEach((result, index) => {
      if (result.status === "fulfilled") {
        console.log(`[SUCCESS] ${labels[index]}`);
      } else {
        console.error(`[FAILED] ${labels[index]}:`, result.reason);
      }
    });

    this.restConnected = results.every(
      (result) => result.status === "fulfilled",
    );

    console.log("\nConnecting WebSocket...");

    await this.connectWebSocket();
  }

  async disconnect(): Promise<void> {
    this.stopped = true;
    this.reconnecting = false;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.clearHeartbeat();

    this.websocketConnected = false;

    const ws = this.ws;
    this.ws = null;

    if (ws) {
      await new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }

        ws.once("close", () => resolve());
        ws.close();
      });
    }

    console.log("[DISCONNECTED]");
  }

  // ------------------------------------------------
  // WebSocket Connection
  // ------------------------------------------------

  private connectWebSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.stopped) {
        resolve();
        return;
      }

      const ws = new WebSocket(WS_URL);

      this.ws = ws;

      let opened = false;

      ws.on("open", () => {
        opened = true;

        this.websocketConnected = true;
        this.reconnecting = false;

        console.log("[CONNECTED] WebSocket");

        this.subscribe();
        this.startHeartbeat();

        this.emit("connectionStatus", true);

        resolve();
      });

      ws.on("message", (data) => {
        this.handleMessage(data.toString());
      });

      ws.on("error", (error) => {
        console.error("[WEBSOCKET ERROR]", error.message);

        this.emit("error", error);

        if (!opened) {
          reject(error);
        }
      });

      ws.on("close", () => {
        this.websocketConnected = false;

        this.clearHeartbeat();

        console.log("[WEBSOCKET CLOSED]");

        this.emit("connectionStatus", false);

        if (!this.stopped) {
          this.scheduleReconnect();
        }
      });
    });
  }

  // ------------------------------------------------
  // Subscriptions
  // ------------------------------------------------

  private subscribe(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }

    const topics = ["trade", "realtimes", "depth"];

    for (const topic of topics) {
      const message = {
        symbol: this.symbol,
        topic,
        event: "sub",
        params: {
          binary: false,
        },
      };

      this.ws.send(JSON.stringify(message));

      console.log(`[SUBSCRIBED] ${topic}`);
    }
  }

  // ------------------------------------------------
  // Heartbeat
  // ------------------------------------------------

  private startHeartbeat(): void {
    this.clearHeartbeat();

    this.heartbeatTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(
          JSON.stringify({
            ping: Date.now(),
          }),
        );
      }
    }, HEARTBEAT_INTERVAL);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  // ------------------------------------------------
  // Automatic Reconnect
  // ------------------------------------------------

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) {
      return;
    }

    this.reconnecting = true;

    console.log(`[RECONNECT] Trying again in ${RECONNECT_DELAY} ms`);

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;

      if (this.stopped) return;

      try {
        await this.connectWebSocket();
      } catch (error) {
        console.error("[RECONNECT FAILED]", error);

        this.scheduleReconnect();
      }
    }, RECONNECT_DELAY);
  }

  // ------------------------------------------------
  // WebSocket Message Handler
  // ------------------------------------------------

  private handleMessage(raw: string): void {
    let message: WsMessage;

    try {
      message = JSON.parse(raw) as WsMessage;
    } catch {
      console.error("[INVALID WS JSON]", raw);
      return;
    }

    if (message.pong !== undefined) {
      return;
    }

    this.lastMessageAt = Date.now();

    switch (message.topic) {
      case "trade":
        this.handleTrades(message);
        break;

      case "realtimes":
        this.handleTicker(message);
        break;

      case "depth":
        this.handleDepth(message);
        break;
    }
  }

  // ------------------------------------------------
  // Trade Normalizer
  // ------------------------------------------------

  private handleTrades(message: WsMessage): void {
    const data = Array.isArray(message.data)
      ? message.data
      : message.data
        ? [message.data]
        : [];

    for (const item of data) {
      const raw = item as Record<string, unknown>;

      const trade: Trade = {
        id: String(raw.v),
        symbol: this.symbol,
        price: String(raw.p),
        quantity: String(raw.q),
        timestamp: Number(raw.t),
        receivedAt: Date.now(),
        side: raw.m === true ? "BUY" : "SELL",
      };

      this.recentTrades.push(trade);

      if (this.recentTrades.length > RECENT_TRADES_LIMIT) {
        this.recentTrades.shift();
      }

      this.emit("trade", trade);
    }
  }

  // ------------------------------------------------
  // Ticker Normalizer
  // ------------------------------------------------

  private handleTicker(message: WsMessage): void {
    const data = Array.isArray(message.data) ? message.data[0] : message.data;

    if (!data) return;

    const raw = data as Record<string, unknown>;

    this.ticker = {
      symbol: this.symbol,
      lastPrice: String(raw.c),
      openPrice: String(raw.o),
      highPrice: String(raw.h),
      lowPrice: String(raw.l),
      baseVolume: String(raw.v),
      quoteVolume: String(raw.qv),
      exchangeTime: Number(raw.t),
      receivedAt: Date.now(),
    };

    this.emit("priceChange", this.ticker);
  }

  // ------------------------------------------------
  // Order Book Normalizer
  // ------------------------------------------------

  private normalizeOrderBook(raw: DepthResponse): OrderBook {
    return {
      symbol: this.symbol,

      bids: raw.b.map((level) => ({
        price: String(level[0]),
        quantity: String(level[1]),
      })),

      asks: raw.a.map((level) => ({
        price: String(level[0]),
        quantity: String(level[1]),
      })),

      exchangeTime: Number(raw.t),
      receivedAt: Date.now(),
    };
  }

  private handleDepth(message: WsMessage): void {
    const data = Array.isArray(message.data) ? message.data[0] : message.data;

    if (!data) return;

    const raw = data as DepthResponse;

    this.orderBook = this.normalizeOrderBook(raw);

    this.emit("orderBookChange", this.orderBook);
  }
}
