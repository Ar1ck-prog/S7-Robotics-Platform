import { Injectable } from '@nestjs/common';

/**
 * Thin client for the official WhatsApp Business Cloud API (graph.facebook.com).
 * The access token is passed per call and never logged; error texts are cut and stripped of anything token-like.
 */

/** Transient Meta errors worth retrying (Cloud API error-codes reference). Everything else needs a person or a fix. */
const RETRYABLE = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131056, 133004]);
const AUTH = new Set([0, 190, 200]);

export class MetaApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean,
    readonly authProblem = false,
    readonly httpStatus: number | null = null,
  ) {
    super(message);
  }
}

export interface SendResult {
  wamid: string;
}

export interface MetaTemplate {
  name: string;
  language: string;
  status: string;
  category: string;
  /** number of {{n}} placeholders in the body */
  bodyParams: number;
  bodyText: string | null;
}

const clean = (s: unknown) =>
  String(s ?? 'Meta API error')
    .replace(/(EAA|Bearer )[A-Za-z0-9._-]+/g, '[redacted]')
    .slice(0, 300);

@Injectable()
export class CloudApiClient {
  /** overridable in tests; production always talks to graph.facebook.com */
  baseUrl = 'https://graph.facebook.com';
  timeoutMs = 15_000;

  private async call<T>(token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: init.method ?? 'GET',
        headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      const timeout = (e as Error).name === 'TimeoutError';
      throw new MetaApiError(timeout ? 'timeout' : 'network', timeout ? 'Meta API не ответил вовремя' : 'Нет связи с Meta API', true);
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (res.ok) return data as T;
    const err = data?.error ?? {};
    const code = Number(err.code);
    const details = err.error_data?.details;
    return Promise.reject(
      new MetaApiError(
        Number.isFinite(code) ? String(code) : `http_${res.status}`,
        clean(details ? `${err.message ?? ''} — ${details}` : err.message),
        RETRYABLE.has(code) || res.status >= 500 || res.status === 429,
        AUTH.has(code) || res.status === 401,
        res.status,
      ),
    );
  }

  async phoneInfo(token: string, version: string, phoneNumberId: string) {
    return this.call<{ id: string; display_phone_number?: string; verified_name?: string; quality_rating?: string }>(
      token,
      `/${version}/${phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating`,
    );
  }

  async sendText(token: string, version: string, phoneNumberId: string, to: string, body: string): Promise<SendResult> {
    const r = await this.call<{ messages?: { id: string }[] }>(token, `/${version}/${phoneNumberId}/messages`, {
      method: 'POST',
      body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body } },
    });
    const wamid = r.messages?.[0]?.id;
    if (!wamid) throw new MetaApiError('no_id', 'Meta не вернул идентификатор сообщения', false);
    return { wamid };
  }

  async sendTemplate(
    token: string,
    version: string,
    phoneNumberId: string,
    to: string,
    t: { name: string; language: string; params: string[] },
  ): Promise<SendResult> {
    const components = t.params.length ? [{ type: 'body', parameters: t.params.map((text) => ({ type: 'text', text })) }] : [];
    const r = await this.call<{ messages?: { id: string }[] }>(token, `/${version}/${phoneNumberId}/messages`, {
      method: 'POST',
      body: {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'template',
        template: { name: t.name, language: { code: t.language }, components },
      },
    });
    const wamid = r.messages?.[0]?.id;
    if (!wamid) throw new MetaApiError('no_id', 'Meta не вернул идентификатор сообщения', false);
    return { wamid };
  }

  async markRead(token: string, version: string, phoneNumberId: string, wamid: string) {
    await this.call(token, `/${version}/${phoneNumberId}/messages`, {
      method: 'POST',
      body: { messaging_product: 'whatsapp', status: 'read', message_id: wamid },
    });
  }

  async templates(token: string, version: string, wabaId: string): Promise<MetaTemplate[]> {
    const r = await this.call<{ data?: any[] }>(token, `/${version}/${wabaId}/message_templates?fields=name,language,status,category,components&limit=200`);
    return (r.data ?? []).map((t) => {
      const body = (t.components ?? []).find((c: any) => c.type === 'BODY');
      const text: string | null = body?.text ?? null;
      const params = new Set((text?.match(/\{\{\s*\d+\s*\}\}/g) ?? []).map((m) => m.replace(/\D/g, '')));
      return {
        name: String(t.name),
        language: String(t.language),
        status: String(t.status),
        category: String(t.category),
        bodyParams: params.size,
        bodyText: text,
      };
    });
  }
}

/** Human explanation of common Cloud API failures for the inbox and the connection diagnostics. */
export function explainMetaError(code: string | null): string | null {
  switch (code) {
    case 'window_closed':
    case '131047':
      return 'Прошло больше 24 часов с последнего сообщения клиента — можно отправить только одобренный шаблон.';
    case '131026':
      return 'Сообщение не доставлено: номер не в WhatsApp или клиент использует старую версию.';
    case '131056':
      return 'Слишком много сообщений этому клиенту подряд — повторим позже.';
    case '130429':
    case '80007':
    case '4':
      return 'Превышен лимит Meta — повторим позже.';
    case '190':
    case '0':
      return 'Токен доступа Meta истёк или недействителен — обновите его в «Интеграции».';
    case '132000':
    case '132001':
    case '132012':
      return 'Шаблон не найден, не одобрен или параметры не совпадают.';
    case '131051':
      return 'Этот тип сообщения не поддерживается.';
    case '130403':
      return 'Клиент заблокировал номер центра.';
    case '368':
    case '131031':
      return 'Аккаунт WhatsApp Business ограничен Meta — проверьте Business Manager.';
    case 'integration_disabled':
      return 'Интеграция WhatsApp выключена — сообщение не отправлено.';
    case 'unknown_delivery':
      return 'Отправка прервалась: неизвестно, дошло ли сообщение. Проверьте и отправьте повторно вручную.';
    case 'timeout':
    case 'network':
      return 'Нет связи с Meta API — повторим автоматически.';
    default:
      return null;
  }
}
