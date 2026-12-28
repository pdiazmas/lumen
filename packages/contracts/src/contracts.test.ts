import {
  DisplayNameSchema,
  AddressInputSchema,
  OrderIssueInputSchema,
  OwnedRestaurantInputSchema,
  CommentCreateSchema,
  IllegalContentNoticeSchema,
  IsoDateTimeSchema,
  knownOnly,
  LinkSchema,
  LocaleSchema,
  ErrorResponseSchema,
  isValidIban,
  LumenError,
  SepaTransferCreateSchema,
  parsePillarList,
  PILLARS,
  PostCreateSchema,
  StickerSchema,
  StoryCreateSchema,
  VideoDetailsSchema,
  VideoUploadQuerySchema,
  extractTags,
  splitRichText,
} from './index';

describe('Pilares (TRV-18)', () => {
  test('vacío o "all" activa todos', () => {
    expect(parsePillarList(undefined)).toEqual([...PILLARS]);
    expect(parsePillarList('all')).toEqual([...PILLARS]);
  });
  test('lista en orden canónico', () => {
    expect(parsePillarList('citas, social')).toEqual(['social', 'citas']);
  });
  test('rechaza nombres desconocidos', () => {
    expect(() => parsePillarList('social,bank')).toThrow(/bank/);
  });
});

describe('Errores comunes', () => {
  test('mensaje genérico y estado HTTP', () => {
    const e = new LumenError('RATE_LIMITED');
    expect(e.status).toBe(429);
    expect(ErrorResponseSchema.parse({ error: { code: e.code, message: e.message } })).toBeTruthy();
  });
  test('un pilar apagado responde como no encontrado', () => {
    expect(new LumenError('PILLAR_DISABLED').status).toBe(404);
  });
});

describe('Hashtags y menciones (SOC-30)', () => {
  test('separa texto, etiquetas y menciones válidas', () => {
    expect(splitRichText('Con @laiagiro en la #FiraDeNadal, a@b.c y @x.')).toEqual([
      { kind: 'text', value: 'Con ' },
      { kind: 'mention', value: 'laiagiro' },
      { kind: 'text', value: ' en la ' },
      { kind: 'hashtag', value: 'FiraDeNadal' },
      { kind: 'text', value: ', a@b.c y @x.' },
    ]);
  });
  test('extrae etiquetas en minúsculas y sin repetir', () => {
    expect(extractTags('#Lleida #lleida #Nadal_2026 @Marta.Soler @marta.soler')).toEqual({
      hashtags: ['lleida', 'nadal_2026'],
      mentions: ['marta.soler'],
    });
  });
  test('un carrusel no repite fotos ni pasa de diez', () => {
    const id = '0190a000-0000-7000-8000-000000000001';
    const base = { caption: '', location: null, hideLikes: false, aiGenerated: false, music: null };
    expect(PostCreateSchema.safeParse({ ...base, mediaIds: [id, id] }).success).toBe(false);
    expect(PostCreateSchema.safeParse({ ...base, mediaIds: [] }).success).toBe(false);
    expect(PostCreateSchema.safeParse({ ...base, mediaIds: [id] }).success).toBe(true);
  });
});

describe('Historias (SOC-08)', () => {
  const mediaId = '0190a000-0000-7000-8000-000000000001';
  test('una encuesta tiene de 2 a 4 opciones y solo puede haber una', () => {
    const poll = { kind: 'encuesta', question: '¿Sushi o pizza?', options: ['Sushi', 'Pizza'] };
    const story = (stickers: unknown[]) =>
      StoryCreateSchema.safeParse({ mediaId, audience: 'todos', stickers }).success;
    expect(story([poll])).toBe(true);
    expect(story([poll, poll])).toBe(false);
    expect(story([{ ...poll, options: ['Sushi'] }])).toBe(false);
  });
  test('los enlaces solo son https', () => {
    expect(StickerSchema.safeParse({ kind: 'enlace', url: 'javascript:alert(1)' }).success).toBe(
      false,
    );
    expect(StickerSchema.safeParse({ kind: 'enlace', url: 'https://lumen.app' }).success).toBe(
      true,
    );
  });
});

describe('Vídeo (SOC-05, SOC-06)', () => {
  test('el recorte termina después de empezar y los números llegan como texto', () => {
    expect(VideoUploadQuerySchema.parse({ inicio: '1.5', fin: '4' })).toEqual({
      filtro: 'normal',
      inicio: 1.5,
      fin: 4,
    });
    expect(VideoUploadQuerySchema.safeParse({ inicio: '4', fin: '2' }).success).toBe(false);
    expect(VideoUploadQuerySchema.safeParse({ filtro: 'sepia' }).success).toBe(false);
  });

  test('cada subtítulo acaba después de empezar', () => {
    const cue = (startMs: number, endMs: number) => ({
      subtitles: [{ startMs, endMs, text: 'Hola' }],
      overlay: null,
    });
    expect(VideoDetailsSchema.safeParse(cue(0, 1000)).success).toBe(true);
    expect(VideoDetailsSchema.safeParse(cue(1000, 1000)).success).toBe(false);
  });
});

describe('Enlace del perfil (SOC-01)', () => {
  test('un texto que no es una URL no lanza: solo no valida', () => {
    expect(LinkSchema.safeParse('hola').success).toBe(false);
    expect(LinkSchema.safeParse('https://user:pw@lumen.app').success).toBe(false);
    expect(LinkSchema.safeParse('https://lumen.app/marta').success).toBe(true);
  });
});

describe('Aviso de contenido ilegal (CUM-02, DSA art. 16.2.c)', () => {
  const notice = {
    url: 'https://lumen.example/p/1',
    explanation: 'Vende entradas falsas para un concierto.',
    childAbuse: false,
    name: null,
    email: null,
    goodFaith: true,
  };

  test('sin nombre ni correo solo vale si trata de abuso sexual infantil', () => {
    expect(IllegalContentNoticeSchema.safeParse(notice).success).toBe(false);
    expect(IllegalContentNoticeSchema.safeParse({ ...notice, childAbuse: true }).success).toBe(
      true,
    );
    expect(
      IllegalContentNoticeSchema.safeParse({ ...notice, name: 'Rosa', email: 'rosa@example.com' })
        .success,
    ).toBe(true);
  });
});

describe('Dirección de entrega (ROB-12)', () => {
  test('una dirección solo con caracteres invisibles no vale', () => {
    const address = { label: 'Casa', instructions: '', contactless: false };
    expect(AddressInputSchema.safeParse({ ...address, line: '\u200b'.repeat(8) }).success).toBe(
      false,
    );
    expect(AddressInputSchema.parse({ ...address, line: ' Carrer Major 14 ' }).line).toBe(
      'Carrer Major 14',
    );
  });
});

describe('Textos de Comida (R2B-04, R2B-12)', () => {
  test('una nota va seguida: con saltos de línea taparía los demás pedidos', () => {
    const issue = { reason: 'no-llego', items: [], text: ` Llamé${'\n'.repeat(80)}y nada\u202e ` };
    expect(OrderIssueInputSchema.parse(issue).text).toBe('Llamé y nada');
  });

  test.each([
    ['LUMEN Oficial', false],
    ['L U M E N', false],
    ['Lυmεn', false],
    ['Volumen', true],
    ['La Lumbre', true],
  ])('«%s» como nombre de un local: %s', (name, valid) => {
    expect(OwnedRestaurantInputSchema.shape.name.safeParse(name).success).toBe(valid);
  });
});

describe('Texto de un comentario (ROB-02, ROB-03)', () => {
  test('solo caracteres invisibles no es un comentario', () => {
    expect(CommentCreateSchema.safeParse({ body: '\u200b\u200b\ufeff' }).success).toBe(false);
  });

  test('se quitan los invisibles y las líneas en blanco de más; los emojis compuestos se quedan', () => {
    const family = '👩\u200d👧';
    const parsed = CommentCreateSchema.parse({ body: `hola\u200b${'\n'.repeat(50)}${family}` });
    expect(parsed.body).toBe(`hola\n\n${family}`);
  });

  test('los caracteres que invierten el sentido de lectura se quitan (SEG-84)', () => {
    expect(CommentCreateSchema.parse({ body: 'Equipo \u202eNEMUL' }).body).toBe('Equipo NEMUL');
    expect(DisplayNameSchema.parse('Equipo \u202eNEMUL\u202c')).toBe('Equipo NEMUL');
    expect(DisplayNameSchema.safeParse('\u202e\u2066').success).toBe(false);
  });

  test.each(['\u200d\u200d\u200d', '\u200c\u200c', '\u2800\u2800', '\u115f\u1160', '\u3164'])(
    'un texto sin nada que leer (%j) se rechaza',
    (body) => expect(CommentCreateSchema.safeParse({ body }).success).toBe(false),
  );

  test('las líneas que solo llevan espacios cuentan como líneas en blanco', () => {
    const parsed = CommentCreateSchema.parse({ body: `a${'\n \n'.repeat(50)}b` });
    expect(parsed.body).toBe('a\n\nb');
  });
});

describe('IBAN (BAN-10)', () => {
  test.each([
    ['ES91 2100 0418 4502 0005 1332', true],
    ['gb82 west 1234 5698 7654 32', true],
    // Una cifra cambiada, dos cifras cambiadas de sitio, corto y sin letras.
    ['ES91 2100 0418 4502 0005 1333', false],
    ['ES19 2100 0418 4502 0005 1332', false],
    ['ES12', false],
    ['1234567890123456', false],
  ])('%s: %s', (iban, valid) => {
    const parsed = SepaTransferCreateSchema.safeParse({
      iban,
      beneficiary: 'Fontanería Pons',
      amountCents: 100,
      concept: '',
      instant: true,
      idempotencyKey: '01900000-0000-7000-8000-000000000001',
    });
    expect(parsed.success).toBe(valid);
    expect(isValidIban(iban.replace(/\s/g, '').toUpperCase())).toBe(valid);
  });
});

describe('texto que no se ve (R4A-09)', () => {
  test.each([
    ['guion opcional', 'LU\u00ADMEN', 'LUMEN'],
    ['marca árabe de sentido', 'LU\u061CMEN', 'LUMEN'],
    ['ancho cero', 'LU\u200BMEN', 'LUMEN'],
  ])('un nombre pierde el %s', (_case, text, clean) => {
    expect(DisplayNameSchema.parse(text)).toBe(clean);
  });

  test('una explicación opcional hecha solo de eso queda vacía', () => {
    const issue = { reason: 'no-llego', items: [], text: '\u00AD\u2800 ' };
    expect(OrderIssueInputSchema.parse(issue).text).toBe('');
  });
});

describe('fechas y listas que llegan de fuera (CON-01, CON-05)', () => {
  test.each([
    ['2026-12-25T10:00:00.000Z', true],
    ['2026-12-25T10:00:00+01:00', true],
    ['0000-01-01T00:00:00Z', false],
    ['1969-12-31T23:59:59Z', false],
    // Dentro de su huso es 9999, pero en UTC ya no cabe.
    ['9999-12-31T23:59:59-14:00', false],
  ])('%s: %s', (text, valid) => {
    expect(IsoDateTimeSchema.safeParse(text).success).toBe(valid);
  });

  test('de una lista se quita solo lo que esta versión no conoce', () => {
    const list = knownOnly(LocaleSchema).parse(['es', 'fr', 'ca', 3]);
    expect(list).toEqual(['es', 'ca']);
    expect(() => knownOnly(LocaleSchema).parse({ es: 1 })).toThrow();
  });
});
