import { existsSync } from "node:fs";
import { ToobitAuthClient } from "./toobit-auth.js";

interface ApiKeyInfo {
  accountType: string;
}

async function main() {
  console.log("\n");
  console.log("=".repeat(55));
  console.log("          TOOBIT API AUTHENTICATION TEST");
  console.log("=".repeat(55));

  // بارگذاری فایل محیطی بدون نیاز به نصب پکیج اضافی
  if (existsSync(".env")) {
    process.loadEnvFile(".env");
  }

  const apiKey = process.env.TOOBIT_API_KEY;
  const apiSecret = process.env.TOOBIT_API_SECRET;

  const baseUrl = process.env.TOOBIT_BASE_URL ?? "https://api.toobit.com";

  const recvWindow = Number(process.env.TOOBIT_RECV_WINDOW ?? 5000);

  if (!apiKey || !apiSecret) {
    throw new Error("TOOBIT_API_KEY or TOOBIT_API_SECRET is missing.");
  }

  if (!Number.isFinite(recvWindow) || recvWindow < 1 || recvWindow > 60000) {
    throw new Error("Invalid recvWindow.");
  }

  const client = new ToobitAuthClient({
    apiKey,
    apiSecret,
    baseUrl,
    recvWindow,
  });

  console.log("\nConfiguration");
  console.log("---------------------------------------");
  console.log(`Base URL: ${baseUrl}`);
  console.log(`Receive Window: ${recvWindow} ms`);
  console.log("API Key: Loaded");
  console.log("API Secret: Loaded");

  console.log("\nTesting signed request...");
  console.log("---------------------------------------");

  const result = await client.signedRequest<ApiKeyInfo>({
    method: "GET",
    path: "/api/v1/account/checkApiKey",
  });

  console.log("\nAPI RESPONSE");
  console.log("---------------------------------------");
  console.log(JSON.stringify(result, null, 2));

  console.log("\n");
  console.log("=".repeat(55));
  console.log("          AUTHENTICATION SUCCESSFUL");
  console.log("=".repeat(55));
}

main().catch((error) => {
  console.error("\n");
  console.error("=".repeat(55));
  console.error("          AUTHENTICATION FAILED");
  console.error("=".repeat(55));

  console.error(error instanceof Error ? error.message : String(error));

  process.exitCode = 1;
});
