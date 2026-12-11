import { performance } from "node:perf_hooks";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import os from "node:os";

const BASE_URL = "https://api.toobit.com";

const SYMBOL = "ETHUSDT";
const REPEAT_COUNT = 5;
const REQUEST_INTERVAL_MS = 500;
const TIMEOUT_MS = 10_000;

interface EndpointResult {
  name: string;
  url: string;
  headerTimes: number[];
  fullTimes: number[];
  errors: string[];
}

const endpoints = [
  {
    name: "Server Time",
    url: `${BASE_URL}/api/v1/time`,
  },
  {
    name: "Exchange Info",
    url: `${BASE_URL}/api/v1/exchangeInfo`,
  },
  {
    name: "Order Book",
    url: `${BASE_URL}/quote/v1/depth?symbol=${SYMBOL}&limit=5`,
  },
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function calculateStats(values: number[]) {
  if (values.length === 0) {
    return null;
  }

  const sorted = [...values].sort((a, b) => a - b);

  const sum = sorted.reduce((total, value) => total + value, 0);

  const middle = Math.floor(sorted.length / 2);

  const median =
    sorted.length % 2 === 0
      ? (sorted[middle - 1] + sorted[middle]) / 2
      : sorted[middle];

  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    average: sum / sorted.length,
    median,
  };
}

async function measureRequest(url: string) {
  const start = performance.now();

  const response = await fetch(url, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      Accept: "application/json",
    },
  });

  const headersReceived = performance.now();

  const headerTime = headersReceived - start;

  if (!response.ok) {
    const errorBody = await response.text();

    throw new Error(`HTTP ${response.status}: ${errorBody.slice(0, 200)}`);
  }

  await response.json();

  const completed = performance.now();

  return {
    headerTime,
    fullTime: completed - start,
  };
}

async function testEndpoint(endpoint: {
  name: string;
  url: string;
}): Promise<EndpointResult> {
  const result: EndpointResult = {
    name: endpoint.name,
    url: endpoint.url,
    headerTimes: [],
    fullTimes: [],
    errors: [],
  };

  console.log("\n" + "=".repeat(60));
  console.log(`TESTING: ${endpoint.name}`);
  console.log("=".repeat(60));

  console.log("Warm-up request...");

  try {
    const warmup = await measureRequest(endpoint.url);

    console.log(
      `Warm-up: Headers ${warmup.headerTime.toFixed(2)} ms | ` +
        `Full ${warmup.fullTime.toFixed(2)} ms`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    console.log(`Warm-up failed: ${message}`);
  }

  console.log(`\nRunning ${REPEAT_COUNT} measurements...\n`);

  for (let i = 0; i < REPEAT_COUNT; i++) {
    try {
      const measurement = await measureRequest(endpoint.url);

      result.headerTimes.push(measurement.headerTime);
      result.fullTimes.push(measurement.fullTime);

      console.log(
        `Request ${i + 1}: ` +
          `Headers ${measurement.headerTime.toFixed(2)} ms | ` +
          `Full ${measurement.fullTime.toFixed(2)} ms`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      result.errors.push(message);

      console.log(`Request ${i + 1}: FAILED - ${message}`);
    }

    if (i < REPEAT_COUNT - 1) {
      await sleep(REQUEST_INTERVAL_MS);
    }
  }

  return result;
}

function printStats(title: string, values: number[]) {
  const stats = calculateStats(values);

  console.log(`\n${title}`);

  if (!stats) {
    console.log("No successful measurements.");
    return;
  }

  console.log(`Min:     ${stats.min.toFixed(2)} ms`);
  console.log(`Max:     ${stats.max.toFixed(2)} ms`);
  console.log(`Average: ${stats.average.toFixed(2)} ms`);
  console.log(`Median:  ${stats.median.toFixed(2)} ms`);
}

async function main() {
  console.log("\n");
  console.log("=".repeat(60));
  console.log("          TOOBIT REST PERFORMANCE TEST");
  console.log("=".repeat(60));

  console.log(`Symbol: ${SYMBOL}`);
  console.log(`Samples per endpoint: ${REPEAT_COUNT}`);
  console.log(`Timeout: ${TIMEOUT_MS} ms`);
  console.log(`Interval: ${REQUEST_INTERVAL_MS} ms`);

  const results: EndpointResult[] = [];

  for (const endpoint of endpoints) {
    const result = await testEndpoint(endpoint);
    results.push(result);
  }

  console.log("\n\n");
  console.log("=".repeat(60));
  console.log("                 FINAL REPORT");
  console.log("=".repeat(60));

  for (const result of results) {
    console.log(`\n${result.name}`);
    console.log("-".repeat(40));

    printStats("Response Headers:", result.headerTimes);
    printStats("Full Response:", result.fullTimes);

    console.log(`Failed Requests: ${result.errors.length}`);
  }

  // Preserve the measurements in a machine-readable file for GitHub Actions artifacts.
  const report = {
    measuredAt: new Date().toISOString(),
    environment: {
      nodeVersion: process.version,
      platform: process.platform,
      architecture: process.arch,
      hostname: os.hostname(),
    },
    configuration: {
      baseUrl: BASE_URL,
      symbol: SYMBOL,
      warmupRequestsPerEndpoint: 1,
      samplesPerEndpoint: REPEAT_COUNT,
      requestIntervalMs: REQUEST_INTERVAL_MS,
      timeoutMs: TIMEOUT_MS,
    },
    endpoints: results.map((result) => ({
      ...result,
      successfulRequests: result.fullTimes.length,
      failedRequests: result.errors.length,
      responseHeaders: calculateStats(result.headerTimes),
      fullResponse: calculateStats(result.fullTimes),
    })),
  };

  const resultsDirectory = join(process.cwd(), "results");
  await mkdir(resultsDirectory, { recursive: true });
  const reportPath = join(resultsDirectory, "rest-performance-report.json");
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(`\nJSON report saved: ${reportPath}`);

  console.log("\n");
  console.log("=".repeat(60));
  console.log("                 TEST COMPLETED");
  console.log("=".repeat(60));
}

main().catch((error) => {
  console.error("\nTest failed:", error);
  process.exitCode = 1;
});
