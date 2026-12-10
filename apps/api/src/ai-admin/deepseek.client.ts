import { Injectable } from '@nestjs/common';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ToolTurnResult {
  content: string | null;
  toolCalls: ToolCall[];
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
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
 * Estimated list prices, USD per 1M tokens (cache miss). Used for the spending limit and analytics only; the bill on
 * platform.deepseek.com is the source of truth. Unknown models are priced as the most expensive one, so a model
 * name typed in settings can never make the budget look cheaper than it is. Update when DeepSeek changes prices.
 */
export const DEEPSEEK_PRICES: Record<string, { inputPerM: number; outputPerM: number }> = {
  'deepseek-chat': { inputPerM: 0.27, outputPerM: 1.1 },
  'deepseek-reasoner': { inputPerM: 0.55, outputPerM: 2.19 },
};
const MAX_PRICE = { inputPerM: 0.55, outputPerM: 2.19 };
export const priceFor = (model: string) => DEEPSEEK_PRICES[model] ?? MAX_PRICE;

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
    return { content, inputTokens, outputTokens, costUsd: (inputTokens * priceFor(model).inputPerM + outputTokens * priceFor(model).outputPerM) / 1_000_000 };
  }

  /** One model turn with tools (OpenAI-compatible function calling). The caller runs the loop and the tools. */
  async turnWithTools(apiKey: string, model: string, messages: ChatMessage[], tools: ToolSpec[], maxTokens: number): Promise<ToolTurnResult> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.2,
          max_tokens: maxTokens,
          stream: false,
          ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      const timeout = (e as Error).name === 'TimeoutError';
      throw new DeepSeekError(timeout ? 'DeepSeek не ответил вовремя' : 'Нет связи с DeepSeek', true, timeout ? 'timeout' : 'network');
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) {
      const msg =
        res.status === 401
          ? 'Неверный API-ключ DeepSeek'
          : res.status === 402
            ? 'На счёте DeepSeek закончились средства'
            : `DeepSeek вернул ошибку ${res.status}`;
      throw new DeepSeekError(msg, res.status === 429 || res.status >= 500, `http_${res.status}`);
    }
    const msg = data?.choices?.[0]?.message ?? {};
    const toolCalls: ToolCall[] = Array.isArray(msg.tool_calls)
      ? msg.tool_calls.filter((c: any) => c?.type === 'function' && typeof c?.function?.name === 'string').slice(0, 8)
      : [];
    const inputTokens = Number(data?.usage?.prompt_tokens ?? 0);
    const outputTokens = Number(data?.usage?.completion_tokens ?? 0);
    const price = priceFor(model);
    return {
      content: typeof msg.content === 'string' ? msg.content : null,
      toolCalls,
      inputTokens,
      outputTokens,
      costUsd: (inputTokens * price.inputPerM + outputTokens * price.outputPerM) / 1_000_000,
    };
  }
}
