import { MarketDataService } from "./market-data.js";

const SYMBOL = "ETHUSDT";

const market = new MarketDataService(SYMBOL);

function printMarketData(): void {
  const ticker = market.getLatestPrice();
  const book = market.getOrderBook();
  const best = market.getBestBidAsk();
  const trades = market.getRecentTrades();
  const status = market.getConnectionStatus();

  console.log("\n");
  console.log("==================================================");
  console.log("             TOOBIT SPOT MARKET DATA");
  console.log("==================================================");

  console.log(`Symbol: ${SYMBOL}`);

  console.log("\nCONNECTION");
  console.log("------------------------------------------");
  console.log("REST:", status.restConnected ? "CONNECTED" : "DISCONNECTED");
  console.log(
    "WebSocket:",
    status.websocketConnected ? "CONNECTED" : "DISCONNECTED",
  );
  console.log("Reconnecting:", status.reconnecting);
  console.log("Healthy:", status.healthy);

  console.log(
    "Last REST Latency:",
    status.lastRestLatencyMs?.toFixed(2) ?? "N/A",
    "ms",
  );

  if (status.lastMessageAt !== null) {
    console.log("Last Message Age:", Date.now() - status.lastMessageAt, "ms");
  }

  console.log("\nTICKER");
  console.log("------------------------------------------");

  if (ticker) {
    console.log("Last Price:", ticker.lastPrice);
    console.log("Open:", ticker.openPrice);
    console.log("High:", ticker.highPrice);
    console.log("Low:", ticker.lowPrice);
    console.log("Base Volume:", ticker.baseVolume);
    console.log("Quote Volume:", ticker.quoteVolume);
    console.log("Received At:", new Date(ticker.receivedAt).toISOString());
  } else {
    console.log("Waiting for ticker...");
  }

  console.log("\nBEST BID / ASK");
  console.log("------------------------------------------");

  if (best) {
    console.log("Best Bid:", best.bidPrice, "Qty:", best.bidQuantity);

    console.log("Best Ask:", best.askPrice, "Qty:", best.askQuantity);

    console.log("Spread:", best.spread);
  } else {
    console.log("Waiting for order book...");
  }

  console.log("\nORDER BOOK - TOP 5");
  console.log("------------------------------------------");

  if (book) {
    console.log("ASKS");

    for (const level of book.asks.slice(0, 5)) {
      console.log(level.price.padEnd(15), level.quantity);
    }

    console.log("------------------------------");
    console.log("BIDS");

    for (const level of book.bids.slice(0, 5)) {
      console.log(level.price.padEnd(15), level.quantity);
    }
  } else {
    console.log("Waiting for order book...");
  }

  console.log("\nRECENT TRADES - LAST 5");
  console.log("------------------------------------------");

  for (const trade of trades.slice(-5).reverse()) {
    console.log(
      new Date(trade.timestamp).toLocaleTimeString(),
      trade.price.padEnd(15),
      trade.quantity.padEnd(15),
      trade.side,
    );
  }

  console.log("\nRecent Trades in Memory:", trades.length);

  console.log("==================================================");
}

async function main(): Promise<void> {
  console.log("Starting Toobit Spot Market Data...");

  market.on("trade", () => {
    // Trades are stored in MarketDataService.
  });

  market.on("priceChange", () => {
    // Latest ticker is available through getLatestPrice().
  });

  market.on("orderBookChange", () => {
    // Latest order book is available through getOrderBook().
  });

  market.on("error", (error) => {
    console.error("[MARKET DATA ERROR]", error);
  });

  try {
    await market.connect();
  } catch (error) {
    console.error("[STARTUP ERROR]", error);
  }

  printMarketData();

  const displayTimer = setInterval(printMarketData, 2000);

  process.on("SIGINT", async () => {
    console.log("\nStopping Market Data...");

    clearInterval(displayTimer);

    await market.disconnect();

    process.exit(0);
  });
}

main();
