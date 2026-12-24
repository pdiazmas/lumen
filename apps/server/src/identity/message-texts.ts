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
  otp_confirm: {
    es: {
      sms: (v) =>
        `LUMEN: ${v.code} es tu codigo para confirmar un cambio en tu cuenta. Caduca en ${v.minutes} min. No lo compartas.`,
      subject: (v) => `${v.code} es tu código para confirmar un cambio en tu cuenta`,
      title: 'Confirma que eres tú',
      highlight: (v) => v.code!,
      body: (v) =>
        `Escríbelo en la app para confirmar un cambio en tu cuenta. Caduca en ${v.minutes} minutos. LUMEN nunca te lo pedirá por teléfono ni por chat. Si no lo has pedido tú, alguien tiene abierta tu cuenta: ciérrale la sesión en Ajustes, Seguridad.`,
    },
    ca: {
      sms: (v) =>
        `LUMEN: ${v.code} és el teu codi per confirmar un canvi al compte. Caduca en ${v.minutes} min. No el comparteixis.`,
      subject: (v) => `${v.code} és el teu codi per confirmar un canvi al teu compte`,
      title: 'Confirma que ets tu',
      highlight: (v) => v.code!,
      body: (v) =>
        `Escriu-lo a l’app per confirmar un canvi al teu compte. Caduca en ${v.minutes} minuts. LUMEN mai te’l demanarà per telèfon ni per xat. Si no l’has demanat tu, algú té obert el teu compte: tanca-li la sessió a Configuració, Seguretat.`,
    },
    en: {
      sms: (v) =>
        `LUMEN: ${v.code} is your code to confirm a change to your account. It expires in ${v.minutes} min. Do not share it.`,
      subject: (v) => `${v.code} is your code to confirm a change to your account`,
      title: 'Confirm it is you',
      highlight: (v) => v.code!,
      body: (v) =>
        `Enter it in the app to confirm a change to your account. It expires in ${v.minutes} minutes. LUMEN will never ask you for it by phone or chat. If you did not request it, someone has your account open: close their session in Settings, Security.`,
    },
  },
  otp_contact: {
    es: {
      sms: (v) =>
        `LUMEN: ${v.code} es tu codigo para anadir este contacto a tu cuenta. Caduca en ${v.minutes} min. No lo compartas.`,
      subject: (v) => `${v.code} es tu código para añadir este contacto a tu cuenta`,
      title: 'Añade este contacto',
      highlight: (v) => v.code!,
      body: (v) =>
        `Escríbelo en la app para añadir este contacto a tu cuenta. Caduca en ${v.minutes} minutos. LUMEN nunca te lo pedirá por teléfono ni por chat. Si no lo has pedido tú, no hagas nada.`,
    },
    ca: {
      sms: (v) =>
        `LUMEN: ${v.code} és el teu codi per afegir aquest contacte al compte. Caduca en ${v.minutes} min. No el comparteixis.`,
      subject: (v) => `${v.code} és el teu codi per afegir aquest contacte al teu compte`,
      title: 'Afegeix aquest contacte',
      highlight: (v) => v.code!,
      body: (v) =>
        `Escriu-lo a l’app per afegir aquest contacte al teu compte. Caduca en ${v.minutes} minuts. LUMEN mai te’l demanarà per telèfon ni per xat. Si no l’has demanat tu, no facis res.`,
    },
    en: {
      sms: (v) =>
        `LUMEN: ${v.code} is your code to add this contact to your account. It expires in ${v.minutes} min. Do not share it.`,
      subject: (v) => `${v.code} is your code to add this contact to your account`,
      title: 'Add this contact',
      highlight: (v) => v.code!,
      body: (v) =>
        `Enter it in the app to add this contact to your account. It expires in ${v.minutes} minutes. LUMEN will never ask you for it by phone or chat. If you did not request it, you can ignore this.`,
    },
  },
  contact_removed: {
    es: {
      sms: () =>
        'LUMEN: este contacto ya no sirve para entrar en tu cuenta. Si no has sido tu, recuperala en la app.',
      subject: () => 'Este contacto ya no está en tu cuenta de LUMEN',
      title: 'Contacto quitado',
      body: () =>
        'Este contacto ya no sirve para entrar en tu cuenta. Si no has sido tú, recupérala desde la pantalla de entrar de LUMEN.',
    },
    ca: {
      sms: () =>
        "LUMEN: aquest contacte ja no serveix per entrar al teu compte. Si no has estat tu, recupera'l a l'app.",
      subject: () => 'Aquest contacte ja no és al teu compte de LUMEN',
      title: 'Contacte tret',
      body: () =>
        'Aquest contacte ja no serveix per entrar al teu compte. Si no has estat tu, recupera’l des de la pantalla d’entrar de LUMEN.',
    },
    en: {
      sms: () =>
        'LUMEN: this contact no longer signs in to your account. If it was not you, recover it in the app.',
      subject: () => 'This contact is no longer on your LUMEN account',
      title: 'Contact removed',
      body: () =>
        'This contact no longer signs in to your account. If it was not you, recover it from the LUMEN sign-in screen.',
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
