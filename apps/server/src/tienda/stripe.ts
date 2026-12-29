import { LumenError, type ProviderReturn } from '@lumen/contracts';
import type { CardProcessor, CardState } from '@lumen/tienda';
import { Logger } from '@nestjs/common';
import { z } from 'zod';
import type { StripeConfig } from '../config';

const API = 'https://api.stripe.com';
/** Fijada: Stripe cambia nombres de campos entre versiones. */
const VERSION = '2026-12-16.endive';
const TIMEOUT_MS = 15_000;
/** Lo que dura la página de pago: Stripe no admite menos de media hora. */
const SESSION_SECONDS = 31 * 60;
const PAGE = 100;

const IntentSchema = z.object({
  id: z.string(),
  status: z.string(),
  latest_charge: z.string().nullish(),
});
const SessionSchema = z.object({
  id: z.string(),
  status: z.enum(['open', 'complete', 'expired']),
  url: z.url().nullish(),
  payment_intent: IntentSchema.nullish(),
});
const NewSessionSchema = z.object({ id: z.string(), url: z.url() });
const RefundsSchema = z.object({
  data: z.array(
    z.object({ status: z.string().nullish(), metadata: z.record(z.string(), z.string()) }),
  ),
});
const TransfersSchema = z.object({
  data: z.array(z.object({ metadata: z.record(z.string(), z.string()) })),
});
const ChargeSchema = z.object({ transfer_group: z.string().nullish() });
const AccountSchema = z.object({ id: z.string() });
const LinkSchema = z.object({ url: z.url() });
const CapabilitySchema = z.object({
  configuration: z
    .object({
      recipient: z
        .object({
          capabilities: z
            .object({
              stripe_balance: z
                .object({ stripe_transfers: z.object({ status: z.string() }).nullish() })
                .nullish(),
            })
            .nullish(),
        })
        .nullish(),
    })
    .nullish(),
});

type Fields = Record<string, string | number>;

/**
 * Cobros con tarjeta de la Tienda con Stripe Connect (D-297): cobra LUMEN en la página de Stripe y,
 * pasado el plazo de devolución, manda a cada tienda lo suyo. La tarjeta, los documentos y la cuenta
 * bancaria de quien vende nunca pasan por LUMEN. Sin avisos entrantes: se le pregunta.
 */
export class StripeProcessor implements CardProcessor {
  private readonly logger = new Logger('Stripe');

  constructor(
    private readonly config: StripeConfig,
    private readonly now: () => number = Date.now,
  ) {}

  async open({ paymentId, amountCents, back }: Parameters<CardProcessor['open']>[0]) {
    const backUrl = this.backUrl(back);
    const { id, url } = NewSessionSchema.parse(
      await this.form('checkout/sessions', {
        mode: 'payment',
        client_reference_id: paymentId,
        // Solo tarjeta: es lo que se puede autorizar ahora y cobrar después.
        'payment_method_types[0]': 'card',
        'line_items[0][quantity]': 1,
        'line_items[0][price_data][currency]': 'eur',
        'line_items[0][price_data][unit_amount]': amountCents,
        'line_items[0][price_data][product_data][name]': 'LUMEN Tienda',
        'payment_intent_data[capture_method]': 'manual',
        'payment_intent_data[transfer_group]': paymentId,
        expires_at: Math.floor(this.now() / 1000) + SESSION_SECONDS,
        success_url: backUrl,
        cancel_url: backUrl,
      }),
    );
    return { sessionRef: id, url };
  }

  async look(sessionRef: string): Promise<CardState> {
    const session = SessionSchema.parse(
      await this.get(`checkout/sessions/${encodeURIComponent(sessionRef)}`, {
        'expand[]': 'payment_intent',
      }),
    );
    if (session.status === 'expired') return { status: 'cerrada' };
    if (session.status === 'open' && session.url) return { status: 'abierta', url: session.url };
    const intent = session.payment_intent;
    if (intent?.status === 'requires_capture')
      return { status: 'autorizada', intentRef: intent.id };
    if (intent?.status === 'succeeded' && intent.latest_charge)
      return { status: 'cobrada', chargeRef: intent.latest_charge };
    if (intent?.status === 'canceled') return { status: 'cerrada' };
    // Ni sí ni no: tomarlo por cerrado abriría otra página y se podría pagar dos veces.
    throw new Error(`Stripe deja un pago en ${session.status}/${intent?.status}`);
  }

  async capture(intentRef: string): Promise<string> {
    const intent = IntentSchema.parse(
      await this.form(
        `payment_intents/${encodeURIComponent(intentRef)}/capture`,
        {},
        `cobro:${intentRef}`,
      ),
    );
    if (intent.status !== 'succeeded' || !intent.latest_charge)
      throw new Error(`Stripe no confirma un cobro: ${intent.status}`);
    return intent.latest_charge;
  }

  async release(sessionRef: string): Promise<void> {
    const state = await this.look(sessionRef);
    if (state.status === 'abierta')
      await this.form(`checkout/sessions/${encodeURIComponent(sessionRef)}/expire`, {});
    if (state.status === 'autorizada')
      await this.form(`payment_intents/${encodeURIComponent(state.intentRef)}/cancel`, {});
  }

  /**
   * La clave de Stripe solo vale un día y el repaso puede volver más tarde: antes de mover dinero se
   * mira si ya se movió.
   */
  async refund({ chargeRef, amountCents, key }: Parameters<CardProcessor['refund']>[0]) {
    const { data } = RefundsSchema.parse(
      await this.get('refunds', { charge: chargeRef, limit: PAGE }),
    );
    const mine = data.filter((one) => one.metadata.key === key);
    const failed = mine.filter(({ status }) => status === 'failed' || status === 'canceled');
    if (mine.length > failed.length) return;
    await this.form(
      'refunds',
      { charge: chargeRef, amount: amountCents, 'metadata[key]': key },
      `devolucion:${key}:${failed.length}`,
    );
  }

  async transfer(input: Parameters<CardProcessor['transfer']>[0]): Promise<void> {
    const { chargeRef, accountRef, amountCents, key } = input;
    const { transfer_group: group } = ChargeSchema.parse(
      await this.get(`charges/${encodeURIComponent(chargeRef)}`),
    );
    if (!group) throw new Error('Un cobro de Stripe no dice de qué compra es');
    const { data } = TransfersSchema.parse(
      await this.get('transfers', { transfer_group: group, limit: PAGE }),
    );
    if (data.some((one) => one.metadata.key === key)) return;
    await this.form(
      'transfers',
      {
        amount: amountCents,
        currency: 'eur',
        destination: accountRef,
        // Sale de este cobro y no del saldo suelto.
        source_transaction: chargeRef,
        'metadata[key]': key,
      },
      `ingreso:${key}`,
    );
  }

  async createAccount({ ownerId, email }: { ownerId: string; email: string }): Promise<string> {
    const account = await this.json(
      'accounts',
      {
        contact_email: email,
        dashboard: 'express',
        identity: { country: 'es' },
        defaults: {
          responsibilities: { fees_collector: 'application', losses_collector: 'application' },
        },
        configuration: {
          recipient: {
            capabilities: { stripe_balance: { stripe_transfers: { requested: true } } },
          },
        },
      },
      `cuenta:${ownerId}`,
    );
    return AccountSchema.parse(account).id;
  }

  async accountUrl(accountRef: string, back: ProviderReturn): Promise<string> {
    const url = this.backUrl(back);
    const link = await this.json('account_links', {
      account: accountRef,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          configurations: ['recipient'],
          collection_options: { fields: 'eventually_due' },
          return_url: url,
          // Si el enlace caduca se vuelve a LUMEN, que da otro al tocar el botón.
          refresh_url: url,
        },
      },
    });
    return LinkSchema.parse(link).url;
  }

  async isReady(accountRef: string): Promise<boolean> {
    const account = CapabilitySchema.parse(
      await this.call(
        `/v2/core/accounts/${encodeURIComponent(accountRef)}?include=configuration.recipient`,
      ),
    );
    const { capabilities } = account.configuration?.recipient ?? {};
    return capabilities?.stripe_balance?.stripe_transfers?.status === 'active';
  }

  /** A la app se vuelve por una página propia, porque Stripe solo admite direcciones https. */
  private backUrl({ path, app }: ProviderReturn): string {
    const { publicUrl } = this.config;
    return app
      ? `${publicUrl}/v1/tienda/provider-return?to=${encodeURIComponent(path)}`
      : `${publicUrl}${path}`;
  }

  private get(path: string, query: Fields = {}) {
    return this.call(`/v1/${path}?${encode(query)}`);
  }

  private form(path: string, fields: Fields, key?: string) {
    return this.call(`/v1/${path}`, {
      method: 'POST',
      body: encode(fields),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...(key && { 'idempotency-key': key }),
      },
    });
  }

  private json(path: string, body: object, key?: string) {
    return this.call(`/v2/core/${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
        ...(key && { 'idempotency-key': key }),
      },
    });
  }

  /**
   * Solo un «no» del banco es una respuesta para quien paga. Lo demás es un fallo sin código: puede
   * haberse cobrado, y así la compra queda para el repaso. En el registro va el código y nunca lo que
   * contestó, que puede llevar datos.
   */
  private async call(
    path: string,
    init: RequestInit & { headers?: Record<string, string> } = {},
  ): Promise<unknown> {
    const response = await fetch(`${API}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.config.secretKey}`,
        'stripe-version': VERSION,
        ...init.headers,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((error: Error) => {
      throw new Error(`Stripe no responde: ${error.name}`);
    });
    if (response.status === 402) throw new LumenError('CARD_DECLINED');
    if (!response.ok) {
      this.logger.error(`Stripe ha contestado ${response.status} a ${path.split('?')[0]}`);
      throw new Error(`Stripe ha contestado ${response.status}`);
    }
    return response.json();
  }
}

const encode = (fields: Fields) =>
  new URLSearchParams(
    Object.entries(fields).map(([name, value]): [string, string] => [name, String(value)]),
  ).toString();
