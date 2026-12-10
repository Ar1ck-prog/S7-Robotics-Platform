import { Injectable } from '@nestjs/common';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface DeepSeekResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export class DeepSeekError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly code: string,
  ) {
    super(message);
  }
}

/**
 * Estimated list price, USD per 1M tokens (deepseek-chat, cache miss). Used only for the spending limit and analytics;
 * the bill on platform.deepseek.com is the source of truth. Update when DeepSeek changes prices.
 */
export const DEEPSEEK_PRICE = { inputPerM: 0.27, outputPerM: 1.1 };

/** DeepSeek chat completions (OpenAI-compatible). The key is passed per call; it is never logged or stored here. */
@Injectable()
export class DeepSeekClient {
  baseUrl = 'https://api.deepseek.com';
  timeoutMs = 30_000;

  async chat(apiKey: string, model: string, messages: ChatMessage[], opts: { maxTokens?: number; json?: boolean } = {}): Promise<DeepSeekResult> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.3,
          max_tokens: opts.maxTokens ?? 700,
          stream: false,
          ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      const timeout = (e as Error).name === 'TimeoutError';
      throw new DeepSeekError(timeout ? 'DeepSeek не ответил вовремя' : 'Нет связи с DeepSeek', true, timeout ? 'timeout' : 'network');
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) {
      // 401 bad key, 402 no balance, 422/400 bad request: a person must fix; 429/5xx: try again later
      const retryable = res.status === 429 || res.status >= 500;
      const msg =
        res.status === 401
          ? 'Неверный API-ключ DeepSeek'
          : res.status === 402
            ? 'На счёте DeepSeek закончились средства'
            : `DeepSeek вернул ошибку ${res.status}`;
      throw new DeepSeekError(msg, retryable, `http_${res.status}`);
    }
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new DeepSeekError('DeepSeek вернул пустой ответ', true, 'empty');
    const inputTokens = Number(data?.usage?.prompt_tokens ?? 0);
    const outputTokens = Number(data?.usage?.completion_tokens ?? 0);
    return { content, inputTokens, outputTokens, costUsd: (inputTokens * DEEPSEEK_PRICE.inputPerM + outputTokens * DEEPSEEK_PRICE.outputPerM) / 1_000_000 };
  }
}
