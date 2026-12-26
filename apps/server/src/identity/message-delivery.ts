import { LumenError, type Locale, type MessageSender } from '@lumen/contracts';
import { Logger } from '@nestjs/common';
import type { AppConfig, EmailConfig, SmsConfig } from '../config';
import { sentMessages } from '../observability/metrics';
import { messageOutcomes } from '../observability/outcomes';
import { messageText, smsText } from './message-texts';

type Channel = MessageSender['channels'][number];
interface Message {
  address: string;
  template: string;
  vars: Record<string, string>;
  language?: Locale;
}
type Transport = (message: Message) => Promise<void>;

const PROVIDERS: Record<Channel, string> = { email: 'Brevo', sms: 'Twilio' };
const TIMEOUT_MS = 10_000;
/**
 * Códigos que hablan de ese destinatario: un número mal escrito, fijo o que no quiere mensajes no es
 * una avería (RES-04). Todo lo demás es del servicio o de cómo lo tenemos puesto, como un remitente
 * que no vale (RED-04).
 */
const RECIPIENT_CODES: readonly (string | number | undefined)[] = [
  'invalid_parameter',
  ...[21211, 21214, 21610, 21612, 21614, 21635],
];
const logger = new Logger('Mensajes');

/**
 * Llama a la API del proveedor. Si falla, en el registro queda el motivo sin el destinatario ni el
 * código, y quien lo pidió solo sabe que no ha salido.
 */
async function post(channel: Channel, url: string, init: RequestInit): Promise<void> {
  const failed = (reason: string, outage = true) => {
    logger.error(`${PROVIDERS[channel]} ${reason}`.trim());
    sentMessages.inc({ channel, result: outage ? 'fallido' : 'rechazado' });
    if (outage) messageOutcomes.failed(channel);
    return new LumenError('DELIVERY_FAILED');
  };
  const response = await fetch(url, {
    ...init,
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error: Error) => {
    throw failed(`no responde: ${error.name}`);
  });
  if (response.ok) {
    sentMessages.inc({ channel, result: 'enviado' });
    messageOutcomes.ok(channel);
    return;
  }
  const { code } = (await response.json().catch(() => ({}))) as { code?: string | number };
  throw failed(
    `ha rechazado el envío: ${response.status} ${code ?? ''}`,
    response.status !== 400 || !RECIPIENT_CODES.includes(code),
  );
}

/** Lo que escribe una persona del equipo se lee tal cual: ni etiquetas ni saltos perdidos. */
const asHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');

function html(title: string, highlight: string | undefined, body: string): string {
  const code = highlight
    ? `<p style="font:600 34px/1.2 monospace;letter-spacing:6px;margin:24px 0">${highlight}</p>`
    : '';
  return `<div style="max-width:440px;margin:auto;padding:32px 20px;font:16px/1.5 -apple-system,Segoe UI,sans-serif;color:#111"><p style="font-weight:700;letter-spacing:2px">LUMEN</p><h1 style="font-size:20px">${title}</h1>${code}<p style="color:#555">${asHtml(body)}</p></div>`;
}

/** Emails con la API HTTP de Brevo: el plan gratuito de Render no deja salir por SMTP. */
export function brevoEmail({ apiKey, from }: EmailConfig): Transport {
  return ({ address, template, vars, language }) => {
    const text = messageText(template, language);
    const highlight = text.highlight?.(vars);
    const body = text.body(vars);
    return post('email', 'https://api.brevo.com/v3/smtp/email', {
      headers: {
        'api-key': apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'LUMEN', email: from },
        to: [{ email: address }],
        subject: text.subject(vars),
        htmlContent: html(text.title, highlight, body),
        textContent: [text.title, highlight, body].filter(Boolean).join('\n\n'),
        tags: [template],
      }),
    });
  };
}

/** SMS con Twilio, solo a los países permitidos. */
export function twilioSms({ accountSid, authToken, from, prefixes }: SmsConfig): Transport {
  const sender = from.startsWith('MG') ? 'MessagingServiceSid' : 'From';
  const authorization = `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`;
  return async ({ address, template, vars, language }) => {
    if (!prefixes.some((prefix) => address.startsWith(prefix)))
      throw new LumenError('VALIDATION_FAILED', undefined, [
        { path: 'contact.destination', message: 'No enviamos SMS a ese país.' },
      ]);
    await post(
      'sms',
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
      {
        headers: { authorization },
        body: new URLSearchParams({
          To: address,
          [sender]: from,
          Body: smsText(template, vars, language),
        }),
      },
    );
  };
}

/**
 * Cada canal sale por su proveedor. El que no tiene va al buzón simulado y, si el otro sí es real,
 * no se anuncia: la app no debe ofrecer un código que no va a llegar.
 */
export function createMessageSender(
  config: Pick<AppConfig, 'email' | 'sms'>,
  outbox: MessageSender,
): MessageSender {
  const transports: Partial<Record<Channel, Transport>> = {
    ...(config.sms ? { sms: twilioSms(config.sms) } : {}),
    ...(config.email ? { email: brevoEmail(config.email) } : {}),
  };
  const real = Object.keys(transports) as Channel[];
  real.forEach((channel) => messageOutcomes.expect(channel));
  return {
    channels: real.length > 0 ? real : outbox.channels,
    async send(to, template, vars) {
      const transport = transports[to.channel];
      if (!transport) return outbox.send(to, template, vars);
      await transport({ address: to.address, language: to.language, template, vars });
    },
  };
}
