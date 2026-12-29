import { mockProvider } from '../testing/provider';
import { StripeProcessor } from './stripe';

const NOW = Date.UTC(2026, 11, 29, 12);
const stripe = new StripeProcessor(
  { secretKey: 'sk_test_clave', publicUrl: 'https://lumen.example' },
  () => NOW,
);
const intent = (status: string, latest_charge: string | null = null) => ({
  id: 'pi_1',
  status,
  latest_charge,
});
const session = (status: string, payment_intent: unknown = null, url: string | null = null) => ({
  id: 'cs_1',
  status,
  url,
  payment_intent,
  customer_details: { email: 'marta@lumen.example' },
});
const PAGE = 'https://checkout.stripe.com/c/pay/cs_1';

describe('cobros con Stripe (D-297)', () => {
  const { fetchMock, logged, answers } = mockProvider();
  /** Lo que se le ha pedido: a dónde, con qué y con qué clave. */
  const asked = () =>
    fetchMock.mock.calls.map(([url, init]) => ({
      path: String(url).replace('https://api.stripe.com', ''),
      body: init?.body as string | undefined,
      headers: init?.headers as Record<string, string>,
    }));

  test('abre una página que reserva el dinero sin cobrarlo y vuelve a la app', async () => {
    answers({ id: 'cs_1', url: PAGE });
    const back = { path: '/tienda/carrito', app: true };
    expect(await stripe.open({ paymentId: 'pago-1', amountCents: 2_400, back })).toEqual({
      sessionRef: 'cs_1',
      url: PAGE,
    });
    const [call] = asked();
    expect(call!.path).toBe('/v1/checkout/sessions');
    expect(call!.headers.authorization).toBe('Bearer sk_test_clave');
    const sent = Object.fromEntries(new URLSearchParams(call!.body));
    expect(sent).toMatchObject({
      'payment_intent_data[capture_method]': 'manual',
      'payment_intent_data[transfer_group]': 'pago-1',
      'line_items[0][price_data][unit_amount]': '2400',
      'line_items[0][price_data][currency]': 'eur',
      expires_at: String(NOW / 1000 + 1860),
      success_url: 'https://lumen.example/v1/tienda/provider-return?to=%2Ftienda%2Fcarrito',
    });
  });

  test.each([
    [session('open', null, PAGE), { status: 'abierta', url: PAGE }],
    [session('complete', intent('requires_capture')), { status: 'autorizada', intentRef: 'pi_1' }],
    [session('complete', intent('succeeded', 'ch_1')), { status: 'cobrada', chargeRef: 'ch_1' }],
    [session('complete', intent('canceled')), { status: 'cerrada' }],
    [session('expired'), { status: 'cerrada' }],
  ])('entiende cómo va un pago (%#)', async (body, state) => {
    answers(body);
    expect(await stripe.look('cs_1')).toEqual(state);
  });

  test('un pago sin decidir no se toma por cerrado', async () => {
    answers(session('complete', intent('processing')));
    await expect(stripe.look('cs_1')).rejects.toThrow('processing');
  });

  test('el «no» del banco llega como tal; un fallo de Stripe, no', async () => {
    answers({ error: { message: 'secreto' } }, 402);
    await expect(stripe.capture('pi_1')).rejects.toMatchObject({ code: 'CARD_DECLINED' });
    answers({ error: { message: 'secreto' } }, 500);
    const failure = await stripe.capture('pi_1').catch((error: Error) => error);
    expect(failure).not.toHaveProperty('code');
    fetchMock.mockRejectedValueOnce(new Error('red'));
    await expect(stripe.capture('pi_1')).rejects.toThrow('no responde');
    expect(JSON.stringify(logged.mock.calls)).not.toContain('secreto');
  });

  test('devolver e ingresar otra vez lo mismo no mueve dinero', async () => {
    const refund = { chargeRef: 'ch_1', amountCents: 2_400, key: 'pedido-1' };
    answers({ data: [{ status: 'succeeded', metadata: { key: 'pedido-1' } }] });
    await stripe.refund(refund);
    // La que falló se repite, con otra clave: con la misma, Stripe repetiría el fallo.
    answers({ data: [{ status: 'failed', metadata: { key: 'pedido-1' } }] });
    answers({ id: 're_2' });
    await stripe.refund(refund);
    const transfer = {
      chargeRef: 'ch_1',
      accountRef: 'acct_1',
      amountCents: 2_200,
      key: 'pedido-2',
    };
    answers({ transfer_group: 'pago-1' });
    answers({ data: [{ metadata: { key: 'pedido-2' } }] });
    await stripe.transfer(transfer);
    answers({ transfer_group: 'pago-1' });
    answers({ data: [{ metadata: { key: 'otro' } }] });
    answers({ id: 'tr_1' });
    await stripe.transfer(transfer);
    const moved = asked().filter(({ body }) => body);
    expect(moved.map(({ path }) => path)).toEqual(['/v1/refunds', '/v1/transfers']);
    expect(moved[0]!.headers['idempotency-key']).toBe('devolucion:pedido-1:1');
    expect(Object.fromEntries(new URLSearchParams(moved[1]!.body))).toMatchObject({
      destination: 'acct_1',
      source_transaction: 'ch_1',
      amount: '2200',
    });
  });

  test('la cuenta de quien vende se abre en Stripe y puede cobrar cuando lo dice', async () => {
    answers({ id: 'acct_1' });
    expect(await stripe.createAccount({ ownerId: 'laia', email: 'laia@lumen.example' })).toBe(
      'acct_1',
    );
    answers({ url: 'https://accounts.stripe.com/r/acct_1' });
    const back = { path: '/tienda/vender', app: false };
    expect(await stripe.accountUrl('acct_1', back)).toContain('accounts.stripe.com');
    expect(JSON.parse(asked()[1]!.body!).use_case.account_onboarding).toMatchObject({
      return_url: 'https://lumen.example/tienda/vender',
    });
    const ready = (status: string) => ({
      configuration: {
        recipient: { capabilities: { stripe_balance: { stripe_transfers: { status } } } },
      },
    });
    answers(ready('pending'));
    expect(await stripe.isReady('acct_1')).toBe(false);
    answers(ready('active'));
    expect(await stripe.isReady('acct_1')).toBe(true);
  });
});
