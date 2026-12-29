import type { MessageSender } from '@lumen/contracts';
import { Logger } from '@nestjs/common';
import { messageOutcomes } from '../observability/outcomes';
import { createMessageSender } from './message-delivery';

const email = {
  apiKey: 'clave-de-prueba',
  from: 'hola@lumen.example',
  alerts: 'equipo@lumen.example',
};
const sms = { accountSid: 'AC1', authToken: 'secreto', from: '+34600000000', prefixes: ['+34'] };
const otp = { code: '123456', minutes: '10' };

describe('envío de códigos (NUC-01)', () => {
  const outbox: jest.Mocked<MessageSender> = { channels: ['sms', 'email'], send: jest.fn() };
  const fetchMock = jest.spyOn(globalThis, 'fetch');
  const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
  });
  afterAll(() => jest.restoreAllMocks());

  test('el email sale por Brevo en el idioma pedido, con el código en el asunto', async () => {
    const sender = createMessageSender({ email }, outbox);
    await sender.send(
      { channel: 'email', address: 'marta@ejemplo.com', language: 'ca' },
      'otp',
      otp,
    );
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init!.headers).toMatchObject({ 'api-key': 'clave-de-prueba' });
    expect(JSON.parse(init!.body as string)).toMatchObject({
      sender: { email: 'hola@lumen.example' },
      to: [{ email: 'marta@ejemplo.com' }],
      subject: '123456 és el teu codi de LUMEN',
      textContent: expect.stringContaining('123456'),
    });
    expect(outbox.send).not.toHaveBeenCalled();
  });

  test('lo que escribe soporte llega como texto, sin etiquetas y con sus saltos', async () => {
    const sender = createMessageSender({ email }, outbox);
    await sender.send({ channel: 'email', address: 'marta@ejemplo.com' }, 'support_reply', {
      ref: 'S-7',
      text: 'Hola:\n<b>pulsa</b> & entra',
    });
    const { htmlContent } = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
    expect(htmlContent).toContain('Hola:<br>&lt;b&gt;pulsa&lt;/b&gt; &amp; entra');
  });

  test('el SMS sale por Twilio, cabe en uno y solo va a los países permitidos', async () => {
    const sender = createMessageSender({ sms }, outbox);
    await sender.send({ channel: 'sms', address: '+34612345678' }, 'otp', otp);
    const body = fetchMock.mock.calls[0]![1]!.body as URLSearchParams;
    expect(Object.fromEntries(body)).toEqual({
      To: '+34612345678',
      From: '+34600000000',
      Body: 'LUMEN: 123456 es tu codigo. Caduca en 10 min. No lo compartas.',
    });
    await expect(
      sender.send({ channel: 'sms', address: '+882612345678' }, 'otp', otp),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('un destinatario que no existe no es una avería; una clave que no vale, sí (RES-04)', async () => {
    const sender = createMessageSender({ sms }, outbox);
    const answers = async (status: number, code = 21211) => {
      fetchMock.mockResolvedValueOnce(Response.json({ code }, { status }));
      await expect(
        sender.send({ channel: 'sms', address: '+34612345678' }, 'otp', otp),
      ).rejects.toMatchObject({ code: 'DELIVERY_FAILED' });
      return messageOutcomes.list().find(({ name }) => name === 'sms')!.failing;
    };
    expect(await answers(400)).toBe(false);
    // Un remitente nuestro que no vale también llega con un 400 (RED-04).
    expect(await answers(400, 21606)).toBe(true);
    expect(await answers(401)).toBe(true);
  });

  test('solo anuncia los canales con proveedor; sin ninguno, el buzón simulado', () => {
    expect(createMessageSender({}, outbox).channels).toEqual(['sms', 'email']);
    expect(createMessageSender({ email }, outbox).channels).toEqual(['email']);
    expect(createMessageSender({ email, sms }, outbox).channels).toEqual(['sms', 'email']);
  });

  test('un canal sin proveedor sigue yendo al buzón simulado', async () => {
    await createMessageSender({ email }, outbox).send(
      { channel: 'sms', address: '+34612345678' },
      'otp',
      otp,
    );
    expect(outbox.send).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([
    ['lo rechaza', () => Promise.resolve(Response.json({ code: 'unauthorized' }, { status: 401 }))],
    ['no responde', () => Promise.reject(new TypeError('fetch failed'))],
  ])('si el proveedor %s, el registro no lleva el destinatario ni el código', async (_, reply) => {
    fetchMock.mockImplementation(reply);
    await expect(
      createMessageSender({ email }, outbox).send(
        { channel: 'email', address: 'marta@ejemplo.com' },
        'otp',
        otp,
      ),
    ).rejects.toMatchObject({ code: 'DELIVERY_FAILED' });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]![0]).not.toMatch(/marta|123456/);
  });
});
