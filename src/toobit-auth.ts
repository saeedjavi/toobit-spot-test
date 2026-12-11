import { createHmac } from "node:crypto";

export interface ToobitConfig {
  apiKey: string;
  apiSecret: string;
  baseUrl: string;
  recvWindow: number;
}

export interface SignedRequestOptions {
  method: "GET" | "POST" | "DELETE";
  path: string;
  params?: Record<string, string | number>;
}

export class ToobitAuthClient {
  private readonly config: ToobitConfig;

  constructor(config: ToobitConfig) {
    this.config = config;
  }

  private generateSignature(queryString: string): string {
    return createHmac("sha256", this.config.apiSecret)
      .update(queryString)
      .digest("hex");
  }

  async signedRequest<T>(options: SignedRequestOptions): Promise<T> {
    const params = new URLSearchParams();

    for (const [key, value] of Object.entries(options.params ?? {})) {
      params.append(key, String(value));
    }

    params.append("recvWindow", String(this.config.recvWindow));

    params.append("timestamp", String(Date.now()));

    // ترتیب پارامترها در امضا و درخواست یکسان است.
    const unsignedQuery = params.toString();

    const signature = this.generateSignature(unsignedQuery);

    const finalUrl =
      `${this.config.baseUrl}${options.path}` +
      `?${unsignedQuery}&signature=${signature}`;

    const startedAt = performance.now();

    const response = await fetch(finalUrl, {
      method: options.method,
      headers: {
        "X-BB-APIKEY": this.config.apiKey,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });

    const headersReceivedAt = performance.now();

    const responseText = await response.text();

    const completedAt = performance.now();

    let data: unknown;

    try {
      data = responseText ? JSON.parse(responseText) : null;
    } catch {
      throw new Error(`Invalid JSON response. HTTP ${response.status}`);
    }

    if (!response.ok) {
      throw new Error(
        `Toobit API Error | HTTP ${response.status} | ` +
          `${JSON.stringify(data)}`,
      );
    }

    console.log(
      `HTTP Headers: ${(headersReceivedAt - startedAt).toFixed(2)} ms`,
    );

    console.log(`Full Response: ${(completedAt - startedAt).toFixed(2)} ms`);

    return data as T;
  }
}
