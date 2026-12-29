import type { Locale } from '@lumen/contracts';

/** Textos de los mensajes que salen por SMS y email, en el idioma de quien los recibe. */
type Vars = Record<string, string>;

interface MessageText {
  /** Solo los que pueden salir por SMS. Sin acentos fuera del alfabeto GSM: uno solo parte el SMS en dos y dobla su precio. */
  sms?: (v: Vars) => string;
  subject: (v: Vars) => string;
  title: string;
  /** Lo que va destacado en grande, si lo hay. */
  highlight?: (v: Vars) => string;
  body: (v: Vars) => string;
}

/** Acuse y decisión de un aviso de contenido ilegal (DSA art. 16.4 y 16.5): solo por correo. */
const notice = (subject: string, title: string, body: string): MessageText => ({
  subject: (v) => `${subject} ${v.ref}`,
  title,
  body: () => body,
});
const MORE = {
  es: 'Si no estás de acuerdo, puedes enviarnos otro aviso con más información, acudir a un órgano de resolución de litigios certificado o ir a los tribunales.',
  ca: "Si no hi estàs d'acord, pots enviar-nos un altre avís amb més informació, acudir a un òrgan de resolució de litigis certificat o anar als tribunals.",
  en: 'If you disagree, you can send us another notice with more information, go to a certified dispute settlement body or go to court.',
};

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
        `LUMEN: ${v.code} és el teu codi. Caduca al cap de ${v.minutes} min. No el comparteixis.`,
      subject: (v) => `${v.code} és el teu codi de LUMEN`,
      title: 'El teu codi de verificació',
      highlight: (v) => v.code!,
      body: (v) =>
        `Escriu-lo a l'app. Caduca al cap de ${v.minutes} minuts. LUMEN mai te'l demanarà per telèfon ni per xat. Si no l'has demanat tu, no facis res.`,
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
  /** Solo para quien lleva el servidor (ops/alerts.ts). */
  task_failing: {
    es: {
      subject: () => 'LUMEN: algo del servidor no funciona',
      title: 'Una tarea del servidor sigue fallando',
      body: (v) =>
        `No se completa: ${v.tasks}. Ya se ha repetido y sigue igual. Míralo en el panel, en «Estado del servicio». No habrá otro aviso de esto hasta que se arregle y vuelva a fallar.`,
    },
    ca: {
      subject: () => 'LUMEN: alguna cosa del servidor no funciona',
      title: 'Una tasca del servidor continua fallant',
      body: (v) =>
        `No es completa: ${v.tasks}. Ja s’ha repetit i continua igual. Mira-ho al tauler, a «Estado del servicio». No hi haurà cap altre avís d’això fins que s’arregli i torni a fallar.`,
    },
    en: {
      subject: () => 'LUMEN: something on the server is not working',
      title: 'A server task keeps failing',
      body: (v) =>
        `Not completing: ${v.tasks}. It has been retried and still fails. Check it in the panel, under “Estado del servicio”. You won’t get another alert about this until it is fixed and fails again.`,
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
        `LUMEN: ${v.code} és el teu codi per confirmar un canvi al compte. Caduca al cap de ${v.minutes} min. No el comparteixis.`,
      subject: (v) => `${v.code} és el teu codi per confirmar un canvi al teu compte`,
      title: 'Confirma que ets tu',
      highlight: (v) => v.code!,
      body: (v) =>
        `Escriu-lo a l’app per confirmar un canvi al teu compte. Caduca al cap de ${v.minutes} minuts. LUMEN mai te’l demanarà per telèfon ni per xat. Si no l’has demanat tu, algú té obert el teu compte: tanca-li la sessió a Configuració, Seguretat.`,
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
        `LUMEN: ${v.code} es tu codigo para añadir este contacto a tu cuenta. Caduca en ${v.minutes} min. No lo compartas.`,
      subject: (v) => `${v.code} es tu código para añadir este contacto a tu cuenta`,
      title: 'Añade este contacto',
      highlight: (v) => v.code!,
      body: (v) =>
        `Escríbelo en la app para añadir este contacto a tu cuenta. Caduca en ${v.minutes} minutos. LUMEN nunca te lo pedirá por teléfono ni por chat. Si no lo has pedido tú, no hagas nada.`,
    },
    ca: {
      sms: (v) =>
        `LUMEN: ${v.code} és el teu codi per afegir aquest contacte al compte. Caduca al cap de ${v.minutes} min. No el comparteixis.`,
      subject: (v) => `${v.code} és el teu codi per afegir aquest contacte al teu compte`,
      title: 'Afegeix aquest contacte',
      highlight: (v) => v.code!,
      body: (v) =>
        `Escriu-lo a l’app per afegir aquest contacte al teu compte. Caduca al cap de ${v.minutes} minuts. LUMEN mai te’l demanarà per telèfon ni per xat. Si no l’has demanat tu, no facis res.`,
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
        'LUMEN: this email or phone can no longer be used to sign in to your account. If it was not you, recover it in the app.',
      subject: () => 'This email or phone is no longer on your LUMEN account',
      title: 'Email or phone removed',
      body: () =>
        'This email or phone can no longer be used to sign in to your account. If it was not you, recover it from the LUMEN sign-in screen.',
    },
  },
  contact_added: {
    es: {
      sms: () =>
        'LUMEN: hay un contacto nuevo para entrar en tu cuenta. Si no has sido tu, quitalo en Ajustes o recupera la cuenta.',
      subject: () => 'Hay un contacto nuevo en tu cuenta de LUMEN',
      title: 'Contacto nuevo',
      body: () =>
        'Se ha añadido otro correo o teléfono con el que se puede entrar en tu cuenta. Si no has sido tú, quítalo en Ajustes. Si ya no puedes entrar, recupera la cuenta desde la pantalla de entrar de LUMEN.',
    },
    ca: {
      sms: () =>
        "LUMEN: hi ha un contacte nou per entrar al teu compte. Si no has estat tu, treu-lo a l'app o recupera el compte.",
      subject: () => 'Hi ha un contacte nou al teu compte de LUMEN',
      title: 'Contacte nou',
      body: () =>
        'S’ha afegit un altre correu o telèfon amb què es pot entrar al teu compte. Si no has estat tu, treu-lo a Configuració. Si ja no pots entrar, recupera el compte des de la pantalla d’entrar de LUMEN.',
    },
    en: {
      sms: () =>
        'LUMEN: a new email or phone can now be used to sign in to your account. If it was not you, remove it in Settings or recover the account.',
      subject: () => 'There is a new email or phone on your LUMEN account',
      title: 'New email or phone',
      body: () =>
        'Another email or phone can now be used to sign in to your account. If it was not you, remove it in Settings. If you can no longer sign in, recover the account from the LUMEN sign-in screen.',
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
  sessions_closed: {
    es: {
      sms: () =>
        'LUMEN: soporte ha cerrado todas tus sesiones para proteger tu cuenta. Entra de nuevo y revisa Seguridad.',
      subject: () => 'Hemos cerrado tus sesiones de LUMEN',
      title: 'Hemos cerrado todas tus sesiones',
      body: () =>
        'El equipo de soporte ha cerrado la sesión en todos tus dispositivos para proteger tu cuenta. Entra de nuevo y revisa en Ajustes tus contactos (Correo y teléfono) y tus passkeys (Seguridad). Si no lo esperabas, escríbenos desde Ayuda.',
    },
    ca: {
      sms: () =>
        'LUMEN: suport ha tancat totes les teves sessions per protegir el compte. Torna a entrar i revisa Seguretat.',
      subject: () => 'Hem tancat les teves sessions de LUMEN',
      title: 'Hem tancat totes les teves sessions',
      body: () =>
        "L'equip de suport ha tancat la sessió a tots els teus dispositius per protegir el teu compte. Torna a entrar i revisa a Configuració els teus contactes (Correu i telèfon) i les teves passkeys (Seguretat). Si no t'ho esperaves, escriu-nos des d'Ajuda.",
    },
    en: {
      sms: () =>
        'LUMEN: support has closed all your sessions to protect your account. Sign in again and check Security.',
      subject: () => 'We have closed your LUMEN sessions',
      title: 'We have closed all your sessions',
      body: () =>
        "Our support team has signed you out on all your devices to protect your account. Sign in again and, in Settings, check your contacts (Email and phone) and your passkeys (Security). If you weren't expecting this, write to us from Help.",
    },
  },
  password_guessing: {
    es: {
      sms: () =>
        'LUMEN: alguien falla una y otra vez tu contraseña de dos pasos. Si no eres tu, revisa tu correo y Seguridad.',
      subject: () => 'Alguien está probando tu contraseña de LUMEN',
      title: 'Demasiados intentos con tu contraseña',
      body: () =>
        'Alguien ha superado el código de acceso a tu cuenta y está fallando la contraseña de la verificación en dos pasos. Hemos puesto una espera entre intentos. Si no eres tú, puede que lea tu correo o tus SMS: cambia la contraseña de tu correo y revisa Seguridad en LUMEN.',
    },
    ca: {
      sms: () =>
        'LUMEN: fallen un cop i un altre la teva contrasenya de dos passos. Si no ets tu, revisa el teu correu i Seguretat.',
      subject: () => 'Algú està provant la teva contrasenya de LUMEN',
      title: 'Massa intents amb la teva contrasenya',
      body: () =>
        "Algú ha superat el codi d'accés al teu compte i està fallant la contrasenya de la verificació en dos passos. Hem posat una espera entre intents. Si no ets tu, pot ser que llegeixi el teu correu o els teus SMS: canvia la contrasenya del correu i revisa Seguretat a LUMEN.",
    },
    en: {
      sms: () =>
        "LUMEN: someone keeps failing your two-step password. If it isn't you, check your email and Security.",
      subject: () => 'Someone is guessing your LUMEN password',
      title: 'Too many attempts with your password',
      body: () =>
        "Someone got past the sign-in code for your account and keeps failing the two-step verification password. We have added a wait between attempts. If it isn't you, they may be reading your email or texts: change your email password and check Security in LUMEN.",
    },
  },
  access_changed: {
    es: {
      sms: () =>
        'LUMEN: ha cambiado como se entra en tu cuenta (dos pasos o passkeys). Si no eres tu, cierra las sesiones en Seguridad.',
      subject: () => 'Ha cambiado cómo se entra en tu cuenta de LUMEN',
      title: 'Ha cambiado cómo se entra en tu cuenta',
      body: () =>
        'Alguien ha cambiado la verificación en dos pasos o las passkeys de tu cuenta. Si has sido tú, no tienes que hacer nada. Si no, abre Seguridad en LUMEN, cierra las sesiones que no conozcas y revisa esos dos ajustes. Si ya no puedes entrar, recupera la cuenta desde la pantalla de entrar.',
    },
    ca: {
      sms: () =>
        "LUMEN: ha canviat com s'entra al teu compte (dos passos o passkeys). Si no ets tu, tanca les sessions a Seguretat.",
      subject: () => "Ha canviat com s'entra al teu compte de LUMEN",
      title: "Ha canviat com s'entra al teu compte",
      body: () =>
        "Algú ha canviat la verificació en dos passos o les passkeys del teu compte. Si has estat tu, no cal que facis res. Si no, obre Seguretat a LUMEN, tanca les sessions que no coneguis i revisa aquests dos ajustos. Si ja no pots entrar, recupera el compte des de la pantalla d'entrar.",
    },
    en: {
      sms: () =>
        "LUMEN: how to sign in to your account has changed (two-step or passkeys). If it wasn't you, close the sessions in Security.",
      subject: () => 'How to sign in to your LUMEN account has changed',
      title: 'How to sign in to your account has changed',
      body: () =>
        "Someone changed the two-step verification or the passkeys on your account. If it was you, there is nothing to do. If not, open Security in LUMEN, close any session you don't recognise and check both settings. If you can no longer get in, recover the account from the sign-in screen.",
    },
  },
  verification_again: {
    es: {
      sms: () => 'LUMEN: ya puedes volver a verificar tu identidad desde Ajustes.',
      subject: () => 'Puedes volver a verificar tu identidad en LUMEN',
      title: 'Vuelve a verificar tu identidad',
      body: () =>
        'Hemos revisado tu caso y puedes repetir la verificación. Ten tu documento a mano y ábrela en Ajustes, Seguridad, Verifica tu identidad.',
    },
    ca: {
      sms: () => "LUMEN: ja pots tornar a verificar la teva identitat a l'app, a Seguretat.",
      subject: () => 'Pots tornar a verificar la teva identitat a LUMEN',
      title: 'Torna a verificar la teva identitat',
      body: () =>
        'Hem revisat el teu cas i pots repetir la verificació. Tingues el document a mà i obre-la a Configuració, Seguretat, Verifica la teva identitat.',
    },
    en: {
      sms: () => 'LUMEN: you can now verify your identity again from Settings.',
      subject: () => 'You can verify your identity on LUMEN again',
      title: 'Verify your identity again',
      body: () =>
        'We have reviewed your case and you can repeat the verification. Have your document ready and open it in Settings, Security, Verify your identity.',
    },
  },
  username_changed: {
    es: {
      sms: () =>
        'LUMEN: tu nombre de usuario ha cambiado. Si no has sido tu, recupera la cuenta con el de antes.',
      subject: () => 'Tu nombre de usuario de LUMEN ha cambiado',
      title: 'Nombre de usuario cambiado',
      body: (v) =>
        `Tu cuenta ya no se llama @${v.username}. Si no has sido tú, recupérala desde la pantalla de entrar de LUMEN: durante 30 días también puedes hacerlo con ese nombre.`,
    },
    ca: {
      sms: () =>
        "LUMEN: el teu nom d'usuari ha canviat. Si no has estat tu, recupera el compte amb el d'abans.",
      subject: () => 'El teu nom d’usuari de LUMEN ha canviat',
      title: 'Nom d’usuari canviat',
      body: (v) =>
        `El teu compte ja no es diu @${v.username}. Si no has estat tu, recupera’l des de la pantalla d’entrar de LUMEN: durant 30 dies també ho pots fer amb aquest nom.`,
    },
    en: {
      sms: () =>
        'LUMEN: your username has changed. If it was not you, recover your account with the old one.',
      subject: () => 'Your LUMEN username has changed',
      title: 'Username changed',
      body: (v) =>
        `Your account is no longer called @${v.username}. If it was not you, recover it from the LUMEN sign-in screen: for 30 days you can also do it with that name.`,
    },
  },
  recovery_stopped: {
    es: {
      sms: () => 'LUMEN: soporte ha parado la recuperacion de tu cuenta que estaba en marcha.',
      subject: () => 'Hemos parado la recuperación de tu cuenta de LUMEN',
      title: 'Recuperación parada',
      body: () =>
        'El equipo de soporte ha parado la recuperación de tu cuenta que estaba en marcha. Nadie entrará con ella. Si la habías pedido tú, puedes empezar otra desde la pantalla de entrar.',
    },
    ca: {
      sms: () => 'LUMEN: suport ha aturat la recuperacio del teu compte que estava en marxa.',
      subject: () => 'Hem aturat la recuperació del teu compte de LUMEN',
      title: 'Recuperació aturada',
      body: () =>
        'L’equip de suport ha aturat la recuperació del teu compte que estava en marxa. Ningú hi entrarà amb ella. Si l’havies demanat tu, en pots començar una altra des de la pantalla d’entrar.',
    },
    en: {
      sms: () => 'LUMEN: support has stopped the recovery of your account that was under way.',
      subject: () => 'We have stopped the recovery of your LUMEN account',
      title: 'Recovery stopped',
      body: () =>
        'Our support team has stopped the recovery of your account that was under way. Nobody will get in with it. If you had asked for it, you can start another one from the sign-in screen.',
    },
  },
  appeal_answered: {
    es: {
      sms: () => 'LUMEN: ya hemos contestado a tu reclamacion. Entra en la app para leerla.',
      subject: () => 'Hemos contestado a tu reclamación en LUMEN',
      title: 'Tu reclamación tiene respuesta',
      body: () =>
        'Otra persona del equipo ha revisado tu reclamación. Entra en LUMEN para leer la respuesta y sus motivos.',
    },
    ca: {
      sms: () => "LUMEN: ja hem contestat la teva reclamacio. Entra a l'app per llegir-la.",
      subject: () => 'Hem contestat la teva reclamació a LUMEN',
      title: 'La teva reclamació té resposta',
      body: () =>
        'Una altra persona de l’equip ha revisat la teva reclamació. Entra a LUMEN per llegir la resposta i els motius.',
    },
    en: {
      sms: () => 'LUMEN: we have answered your appeal. Open the app to read it.',
      subject: () => 'We have answered your LUMEN appeal',
      title: 'Your appeal has an answer',
      body: () =>
        'Another member of our team has reviewed your appeal. Sign in to LUMEN to read the answer and the reasons.',
    },
  },
  support_answered: {
    es: {
      sms: () => 'LUMEN: soporte ha contestado a tu caso. Entra en la app para leerlo.',
      subject: () => 'Soporte de LUMEN te ha contestado',
      title: 'Soporte te ha contestado',
      body: () =>
        'Hay novedades en tu caso de soporte. Por seguridad no las ponemos aquí: entra en LUMEN y ábrelo en Ayuda y soporte.',
    },
    ca: {
      sms: () => "LUMEN: suport ha contestat el teu cas. Entra a l'app per llegir-lo.",
      subject: () => 'Suport de LUMEN t’ha contestat',
      title: 'Suport t’ha contestat',
      body: () =>
        'Hi ha novetats en el teu cas de suport. Per seguretat no les posem aquí: entra a LUMEN i obre’l a Ajuda i suport.',
    },
    en: {
      sms: () => 'LUMEN: support has replied to your case. Open the app to read it.',
      subject: () => 'LUMEN support has replied',
      title: 'Support has replied',
      body: () =>
        'There is news on your support case. For your safety we do not include it here: sign in to LUMEN and open it in Help and support.',
    },
  },
  support_reply: {
    es: {
      subject: (v) => `Respuesta de soporte de LUMEN (${v.ref})`,
      title: 'Soporte te ha contestado',
      body: (v) =>
        `${v.text}\n\nEste correo no recibe respuestas. Si necesitas algo más, escríbenos otra vez desde LUMEN, en «No puedo entrar», y di tu número: ${v.ref}. Nunca te pediremos códigos ni contraseñas. Si no nos has escrito tú, no hagas nada.`,
    },
    ca: {
      subject: (v) => `Resposta de suport de LUMEN (${v.ref})`,
      title: 'Suport t’ha contestat',
      body: (v) =>
        `${v.text}\n\nAquest correu no rep respostes. Si necessites res més, escriu-nos un altre cop des de LUMEN, a «No puc entrar», i digues el teu número: ${v.ref}. Mai et demanarem codis ni contrasenyes. Si no ens has escrit tu, no facis res.`,
    },
    en: {
      subject: (v) => `LUMEN support reply (${v.ref})`,
      title: 'Support has replied',
      body: (v) =>
        `${v.text}\n\nThis address does not receive replies. If you need anything else, write to us again from LUMEN, under “I can’t sign in”, and mention your number: ${v.ref}. We will never ask you for codes or passwords. If you did not write to us, you can ignore this.`,
    },
  },
  account_closed: {
    es: {
      sms: () =>
        'LUMEN: hemos cerrado tu cuenta. Entra en la app para ver el motivo, reclamar o descargar tus datos.',
      subject: () => 'Hemos cerrado tu cuenta de LUMEN',
      title: 'Hemos cerrado tu cuenta',
      body: () =>
        'Ha sido una decisión de nuestro equipo de moderación. Entra en la app como siempre para ver el motivo, reclamar si no estás de acuerdo, descargar tus datos o borrar la cuenta. Si pagabas LUMEN Plus o un plan de Citas, no se renovará.',
    },
    ca: {
      sms: () =>
        "LUMEN: hem tancat el teu compte. Entra a l'app per veure el motiu, reclamar o baixar les teves dades.",
      subject: () => 'Hem tancat el teu compte de LUMEN',
      title: 'Hem tancat el teu compte',
      body: () =>
        'Ha estat una decisió del nostre equip de moderació. Entra a l’app com sempre per veure el motiu, reclamar si no hi estàs d’acord, baixar les teves dades o esborrar el compte. Si pagaves LUMEN Plus o un pla de Cites, no es renovarà.',
    },
    en: {
      sms: () =>
        'LUMEN: we have closed your account. Open the app to see why, appeal or download your data.',
      subject: () => 'We have closed your LUMEN account',
      title: 'We have closed your account',
      body: () =>
        'Our moderation team took this decision. Sign in to the app as usual to see why, appeal if you disagree, download your data or delete the account. If you were paying for LUMEN Plus or a Dating plan, it will not renew.',
    },
  },
  account_reopened: {
    es: {
      sms: () => 'LUMEN: hemos vuelto a abrir tu cuenta. Entra en la app para ver la decision.',
      subject: () => 'Hemos vuelto a abrir tu cuenta de LUMEN',
      title: 'Tu cuenta vuelve a estar abierta',
      body: () =>
        'Nuestro equipo ha revisado tu caso y ya no está cerrada. Entra en la app para leer la decisión. Si pagabas LUMEN Plus o un plan de Citas, tendrás que volver a contratarlo.',
    },
    ca: {
      sms: () => "LUMEN: hem tornat a obrir el teu compte. Entra a l'app per veure la decisio.",
      subject: () => 'Hem tornat a obrir el teu compte de LUMEN',
      title: 'El teu compte torna a estar obert',
      body: () =>
        'El nostre equip ha revisat el teu cas i ja no està tancat. Entra a l’app per llegir la decisió. Si pagaves LUMEN Plus o un pla de Cites, l’hauràs de tornar a contractar.',
    },
    en: {
      sms: () => 'LUMEN: we have reopened your account. Open the app to read the decision.',
      subject: () => 'We have reopened your LUMEN account',
      title: 'Your account is open again',
      body: () =>
        'Our team has reviewed your case and it is no longer closed. Sign in to the app to read the decision. If you were paying for LUMEN Plus or a Dating plan, you will need to subscribe again.',
    },
  },
  notice_received: {
    es: notice(
      'Hemos recibido tu aviso',
      'Hemos recibido tu aviso',
      'Una persona del equipo revisará el contenido y te escribiremos a esta dirección con la decisión. Si no has avisado tú, no hagas nada.',
    ),
    ca: notice(
      'Hem rebut el teu avís',
      'Hem rebut el teu avís',
      "Una persona de l'equip revisarà el contingut i t'escriurem a aquesta adreça amb la decisió. Si no has avisat tu, no facis res.",
    ),
    en: notice(
      'We have received your notice',
      'We have received your notice',
      "Someone on our team will review the content and we'll write to this address with the decision. If it wasn't you, you can ignore this.",
    ),
  },
  notice_upheld: {
    es: notice(
      'Hemos revisado tu aviso',
      'Hemos tomado una medida',
      `Una persona del equipo ha revisado lo que nos contaste y ha tomado una medida. ${MORE.es}`,
    ),
    ca: notice(
      'Hem revisat el teu avís',
      'Hem pres una mesura',
      `Una persona de l'equip ha revisat el que ens vas explicar i ha pres una mesura. ${MORE.ca}`,
    ),
    en: notice(
      'We have reviewed your notice',
      'We have taken action',
      `Someone on our team has reviewed what you told us and has taken action. ${MORE.en}`,
    ),
  },
  notice_dismissed: {
    es: notice(
      'Hemos revisado tu aviso',
      'No hemos encontrado una infracción',
      `Una persona del equipo ha revisado lo que nos contaste y no ha encontrado una infracción. ${MORE.es}`,
    ),
    ca: notice(
      'Hem revisat el teu avís',
      'No hem trobat cap infracció',
      `Una persona de l'equip ha revisat el que ens vas explicar i no ha trobat cap infracció. ${MORE.ca}`,
    ),
    en: notice(
      'We have reviewed your notice',
      'We did not find a violation',
      `Someone on our team has reviewed what you told us and did not find a violation. ${MORE.en}`,
    ),
  },
  notice_gone: {
    es: notice(
      'Hemos cerrado tu aviso',
      'La cuenta ya no existe',
      'La cuenta a la que se refería tu aviso se ha borrado, con todo lo que había publicado. Si vuelves a ver ese contenido en LUMEN, envíanos otro aviso.',
    ),
    ca: notice(
      'Hem tancat el teu avís',
      'El compte ja no existeix',
      "El compte a què es referia el teu avís s'ha esborrat, amb tot el que havia publicat. Si tornes a veure aquest contingut a LUMEN, envia'ns un altre avís.",
    ),
    en: notice(
      'We have closed your notice',
      'The account no longer exists',
      'The account your notice was about has been deleted, along with everything it had posted. If you see that content on LUMEN again, send us another notice.',
    ),
  },
};

export const MESSAGE_TEMPLATES = Object.keys(TEXTS);

export function messageText(template: string, language: Locale = 'es') {
  const text = TEXTS[template]?.[language];
  if (!text) throw new Error(`No hay texto para el mensaje ${template}`);
  return text;
}

export function smsText(template: string, vars: Vars, language?: Locale): string {
  const { sms } = messageText(template, language);
  if (!sms) throw new Error(`El mensaje ${template} no sale por SMS`);
  return sms(vars);
}
