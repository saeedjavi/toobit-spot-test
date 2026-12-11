import { existsSync } from "node:fs";
import { ToobitAuthClient } from "./toobit-auth.js";

interface OrderTestRequest {
  symbol: string;
  side: string;
  type: string;
  timeInForce: string;
  quantity: string;
  price: string;
}

async function main() {
  console.log("\n");
  console.log("=".repeat(55));
  console.log("           TOOBIT SPOT ORDER TEST");
  console.log("=".repeat(55));

  if (existsSync(".env")) {
    process.loadEnvFile(".env");
  }

  const apiKey = process.env.TOOBIT_API_KEY;
  const apiSecret = process.env.TOOBIT_API_SECRET;

  const baseUrl = process.env.TOOBIT_BASE_URL ?? "https://api.toobit.com";

  const recvWindow = Number(process.env.TOOBIT_RECV_WINDOW ?? 5000);

  const price = process.env.TOOBIT_TEST_LIMIT_PRICE;
  const quantity = process.env.TOOBIT_TEST_QUANTITY;

  if (!apiKey || !apiSecret) {
    throw new Error("API credentials are missing.");
  }

  if (!price || !quantity) {
    throw new Error(
      "TOOBIT_TEST_LIMIT_PRICE and " +
        "TOOBIT_TEST_QUANTITY must be configured.",
    );
  }

  if (
    !Number.isFinite(Number(price)) ||
    Number(price) <= 0 ||
    !Number.isFinite(Number(quantity)) ||
    Number(quantity) <= 0
  ) {
    throw new Error("Invalid price or quantity.");
  }

  const client = new ToobitAuthClient({
    apiKey,
    apiSecret,
    baseUrl,
    recvWindow,
  });

  const order: OrderTestRequest = {
    symbol: "ETHUSDT",
    side: "BUY",
    type: "LIMIT",
    timeInForce: "GTC",
    quantity,
    price,
  };

  console.log("\nTEST ORDER PARAMETERS");
  console.log("---------------------------------------");
  console.log(`Symbol: ${order.symbol}`);
  console.log(`Side: ${order.side}`);
  console.log(`Type: ${order.type}`);
  console.log(`Time In Force: ${order.timeInForce}`);
  console.log(`Quantity: ${order.quantity}`);
  console.log(`Price: ${order.price}`);
  console.log(
    `Total Value: ${(Number(quantity) * Number(price)).toFixed(8)} USDT`,
  );

  console.log("\nSending test order...");
  console.log("---------------------------------------");

  const startedAt = performance.now();

  const result = await client.signedRequest<Record<string, unknown>>({
    method: "POST",
    path: "/api/v1/spot/orderTest",
    params: order,
  });

  const completedAt = performance.now();

  console.log("\nORDER TEST RESPONSE");
  console.log("---------------------------------------");
  console.log(JSON.stringify(result, null, 2));

  console.log(
    `\nTotal Test Duration: ${(completedAt - startedAt).toFixed(2)} ms`,
  );

  console.log("\n");
  console.log("=".repeat(55));
  console.log("             ORDER TEST SUCCESSFUL");
  console.log("=".repeat(55));
  console.log("No order was sent to the matching engine.");
}

main().catch((error) => {
  console.error("\n");
  console.error("=".repeat(55));
  console.error("              ORDER TEST FAILED");
  console.error("=".repeat(55));

  console.error(error instanceof Error ? error.message : String(error));

  process.exitCode = 1;
});
