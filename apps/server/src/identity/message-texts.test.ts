import { LocaleSchema } from '@lumen/contracts';
import { MESSAGE_TEMPLATES, messageText } from './message-texts';

/** El alfabeto que cabe en un SMS de 160: con una sola letra de fuera, el máximo baja a 70. */
const GSM_7 = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà]*$/;
const SMS_MAX = 160;
const VARS = { code: '123456', minutes: '10', hours: '24', username: 'u'.repeat(30) };

const texts = MESSAGE_TEMPLATES.flatMap((template) =>
  LocaleSchema.options.map((language) => ({
    template,
    language,
    sms: messageText(template, language).sms,
  })),
).flatMap(({ sms, ...text }) => (sms ? { ...text, text: sms(VARS) } : []));

test.each(texts)('$template en $language cabe en un solo SMS', ({ text }) => {
  expect(text).toMatch(GSM_7);
  expect(text.length).toBeLessThanOrEqual(SMS_MAX);
});
