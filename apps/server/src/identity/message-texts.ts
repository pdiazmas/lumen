import type { Locale } from '@lumen/contracts';

/** Textos de los mensajes que salen por SMS y email, en el idioma de quien los recibe. */
type Vars = Record<string, string>;

interface MessageText {
  /** Sin acentos fuera del alfabeto GSM: uno solo parte el SMS en dos y dobla su precio. */
  sms: (v: Vars) => string;
  subject: (v: Vars) => string;
  title: string;
  /** Lo que va destacado en grande, si lo hay. */
  highlight?: (v: Vars) => string;
  body: (v: Vars) => string;
}

const TEXTS: Record<string, Record<Locale, MessageText>> = {
  otp: {
    es: {
      sms: (v) => `LUMEN: ${v.code} es tu codigo. Caduca en ${v.minutes} min. No lo compartas.`,
      subject: (v) => `${v.code} es tu código de LUMEN`,
      title: 'Tu código de verificación',
      highlight: (v) => v.code!,
      body: (v) =>
        `Escríbelo en la app. Caduca en ${v.minutes} minutos. LUMEN nunca te lo pedirá por teléfono ni por chat. Si no lo has pedido tú, no hagas nada.`,
    },
    ca: {
      sms: (v) =>
        `LUMEN: ${v.code} és el teu codi. Caduca en ${v.minutes} min. No el comparteixis.`,
      subject: (v) => `${v.code} és el teu codi de LUMEN`,
      title: 'El teu codi de verificació',
      highlight: (v) => v.code!,
      body: (v) =>
        `Escriu-lo a l'app. Caduca en ${v.minutes} minuts. LUMEN mai te'l demanarà per telèfon ni per xat. Si no l'has demanat tu, no facis res.`,
    },
    en: {
      sms: (v) => `LUMEN: ${v.code} is your code. It expires in ${v.minutes} min. Don't share it.`,
      subject: (v) => `${v.code} is your LUMEN code`,
      title: 'Your verification code',
      highlight: (v) => v.code!,
      body: (v) =>
        `Enter it in the app. It expires in ${v.minutes} minutes. LUMEN will never ask you for it by phone or chat. If you didn't request it, you can ignore this.`,
    },
  },
  recovery_started: {
    es: {
      sms: (v) =>
        `LUMEN: alguien ha pedido recuperar tu cuenta. Si no has sido tu, cancelalo en la app antes de ${v.hours} h.`,
      subject: () => 'Alguien ha pedido recuperar tu cuenta de LUMEN',
      title: 'Recuperación de tu cuenta',
      body: (v) =>
        `Alguien ha pedido recuperar tu cuenta. Si no has sido tú, abre LUMEN y cancélalo antes de ${v.hours} horas.`,
    },
    ca: {
      sms: (v) =>
        `LUMEN: han demanat recuperar el teu compte. Si no has estat tu, cancela-ho a l'app abans de ${v.hours} h.`,
      subject: () => 'Han demanat recuperar el teu compte de LUMEN',
      title: 'Recuperació del teu compte',
      body: (v) =>
        `Algú ha demanat recuperar el teu compte. Si no has estat tu, obre LUMEN i cancel·la-ho abans de ${v.hours} hores.`,
    },
    en: {
      sms: (v) =>
        `LUMEN: someone asked to recover your account. If it wasn't you, cancel it in the app within ${v.hours} h.`,
      subject: () => 'Someone asked to recover your LUMEN account',
      title: 'Account recovery',
      body: (v) =>
        `Someone asked to recover your account. If it wasn't you, open LUMEN and cancel it within ${v.hours} hours.`,
    },
  },
};

export function messageText(template: string, language: Locale = 'es') {
  const text = TEXTS[template]?.[language];
  if (!text) throw new Error(`No hay texto para el mensaje ${template}`);
  return text;
}
