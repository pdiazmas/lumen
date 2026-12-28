import { RuleClassifier } from '../classifier';

const classifier = new RuleClassifier();

/** Al menos una frase por motivo y, donde hay formas, una por forma. */
test.each([
  ['fraude', 'Cripto garantizada, doblas en un mes'],
  ['fraude', 'criptomonedas garantizadas'],
  ['fraude', 'Hazme un Bizum y te lo guardo'],
  ['fraude', 'Demano pagament per avançat'],
  ['spam', 'Gana dinero rápido desde casa'],
  ['spam', 'Click here now'],
  ['acoso', 'Te voy a encontrar'],
  ['acoso', 'Et mataré'],
  ['odio', 'Son una raza inferior'],
  ['menor', 'tengo 15 años'],
  ['menor', 'Tinc 16 anys'],
])('señala %s en «%s» (COD-11)', async (reason, text) => {
  expect((await classifier.classifyText(text)).reasons).toEqual([reason]);
});

test.each(['Quedamos a cenar el viernes', 'tengo 25 años', 'calidad garantizada'])(
  'no señala nada en «%s»',
  async (text) => {
    expect(await classifier.classifyText(text)).toEqual({ reasons: [], score: 0 });
  },
);
