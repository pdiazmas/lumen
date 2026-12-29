/**
 * La web de avisos (D-287): recibe los avisos de LUMEN con la app cerrada. En un iPhone solo puede
 * hacerlo añadida a la pantalla de inicio. No tiene sesión ni enseña nada de la cuenta.
 */
const TEXTS = {
  es: {
    title: 'Avisos de LUMEN',
    install: 'Para que el iPhone te avise, añade antes esta página a la pantalla de inicio:',
    install1: 'Toca el botón de compartir. En los iPhone más nuevos está en el menú «···».',
    install2: 'Elige «Añadir a pantalla de inicio». Si no sale, toca antes «Más».',
    install3: 'Vuelve a la pantalla de inicio y abre «Avisos».',
    unsupported:
      'Este navegador no puede recibir avisos. En un iPhone hace falta iOS 16.4 o posterior.',
    code: 'Código de LUMEN',
    where: 'Está en LUMEN, en Ajustes, Notificaciones. Vale media hora.',
    activate: 'Activar avisos',
    linked:
      'Los avisos llegan a este móvil. Deja «Avisos» en la pantalla de inicio: si la quitas, dejan de llegar.',
    open: 'Abrir LUMEN',
    again: 'Usar otro código',
    working: 'Activando. Puede tardar un minuto.',
    denied: 'Los avisos están bloqueados. Permítelos en Ajustes del móvil, Notificaciones, Avisos.',
    wrong: 'Ese código no vale o ha caducado. Pide otro en LUMEN.',
    failed: 'No se ha podido activar. Comprueba la conexión y prueba con un código nuevo.',
  },
  ca: {
    title: 'Avisos de LUMEN',
    install: 'Perquè l’iPhone t’avisi, afegeix abans aquesta pàgina a la pantalla d’inici:',
    install1: 'Toca el botó de compartir. Als iPhone més nous és al menú «···».',
    install2: 'Tria «Afegir a la pantalla d’inici». Si no surt, toca abans «Més».',
    install3: 'Torna a la pantalla d’inici i obre «Avisos».',
    unsupported: 'Aquest navegador no pot rebre avisos. En un iPhone cal iOS 16.4 o posterior.',
    code: 'Codi de LUMEN',
    where: 'És a LUMEN, a Configuració, Notificacions. Val mitja hora.',
    activate: 'Activar avisos',
    linked:
      'Els avisos arriben a aquest mòbil. Deixa «Avisos» a la pantalla d’inici: si la treus, deixen d’arribar.',
    open: 'Obrir LUMEN',
    again: 'Fer servir un altre codi',
    working: 'Activant. Pot trigar un minut.',
    denied:
      'Els avisos estan bloquejats. Permet-los a la configuració del mòbil, Notificacions, Avisos.',
    wrong: 'Aquest codi no val o ha caducat. Demana’n un altre a LUMEN.',
    failed: 'No s’ha pogut activar. Comprova la connexió i prova amb un codi nou.',
  },
  en: {
    title: 'LUMEN notifications',
    install: 'For your iPhone to notify you, first add this page to the Home Screen:',
    install1: 'Tap the share button. On newer iPhones it is in the “···” menu.',
    install2: 'Choose “Add to Home Screen”. If you don’t see it, tap “More” first.',
    install3: 'Go back to the Home Screen and open “Avisos”.',
    unsupported:
      'This browser cannot receive notifications. On an iPhone you need iOS 16.4 or later.',
    code: 'LUMEN code',
    where: 'It is in LUMEN, under Settings, Notifications. It lasts half an hour.',
    activate: 'Turn on notifications',
    linked:
      'Notifications arrive on this phone. Keep “Avisos” on the Home Screen: if you remove it, they stop.',
    open: 'Open LUMEN',
    again: 'Use another code',
    working: 'Turning on. It may take a minute.',
    denied: 'Notifications are blocked. Allow them in the phone’s Settings, Notifications, Avisos.',
    wrong: 'That code is wrong or has expired. Get another one in LUMEN.',
    failed: 'Could not turn them on. Check your connection and try a new code.',
  },
};
/** Las pantallas que puede abrir un aviso: nada de lo que traiga la dirección va más allá. */
const SCREENS = ['mensajes', 'notificaciones'];

const language = Object.keys(TEXTS).find((l) => navigator.language.startsWith(l)) ?? 'es';
const text = TEXTS[language];
const el = (id) => document.getElementById(id);
/** Con `reason`, el motivo del navegador entre paréntesis: un fallo suyo no llega al servidor. */
const say = (key, reason) =>
  (el('status').textContent = key ? text[key] + (reason ? ` (${reason})` : '') : '');

document.documentElement.lang = language;
for (const node of document.querySelectorAll('[data-text]'))
  node.textContent = text[node.dataset.text];

// Un iPad dice que es un Mac, pero ningún Mac tiene pantalla táctil.
const isIphone =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const canPush = 'serviceWorker' in navigator && 'PushManager' in window;

function show(id) {
  for (const section of ['install', 'unsupported', 'link', 'linked'])
    el(section).hidden = section !== id;
}

/**
 * La app abre la página con el código puesto. El manifiesto no fija dirección de inicio, así que el
 * icono guarda esta con su código. Va tras la almohadilla: no llega al servidor.
 */
const offered = () => new URLSearchParams(location.hash.slice(1)).get('codigo') ?? '';

/** Un aviso tocado deja aquí la pantalla que hay que abrir en la app. */
function openApp() {
  const screen = location.hash.slice(1);
  if (!SCREENS.includes(screen)) return;
  el('open').href = `lumen://${screen}`;
  history.replaceState(null, '', location.pathname);
  location.href = `lumen://${screen}`;
}

const bytes = (base64url) =>
  Uint8Array.from(atob(base64url.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  );

async function subscribe() {
  const [registration, response] = await Promise.all([
    navigator.serviceWorker.ready,
    fetch('/v1/push-key'),
  ]);
  if (!response.ok) throw new Error('key');
  const { key } = await response.json();
  // Una suscripción hecha con otra llave no sirve: el servidor ya no podría usarla.
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: bytes(key),
  });
}

async function link(event) {
  event.preventDefault();
  const code = el('code')
    .value.replace(/[^0-9a-z]/gi, '')
    .toUpperCase();
  const button = event.target.querySelector('button');
  button.disabled = true;
  say('working');
  try {
    // Lo primero tras el toque: después de esperar a la red, el iPhone ya no deja preguntar.
    if ((await Notification.requestPermission()) !== 'granted') return say('denied');
    const { endpoint, keys } = (await subscribe()).toJSON();
    const response = await fetch('/v1/push-link/claim', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, subscription: { endpoint, keys }, language }),
    });
    if (response.status === 404 || response.status === 400) return say('wrong');
    if (!response.ok) return say('failed', response.status);
    localStorage.setItem('linked', '1');
    say(null);
    show('linked');
  } catch (error) {
    say('failed', error.name);
  } finally {
    button.disabled = false;
  }
}

async function start() {
  if (isIphone && !installed) return show('install');
  if (!canPush) return show('unsupported');
  const registration = await navigator.serviceWorker.register('sw.js');
  const subscribed = await registration.pushManager.getSubscription();
  el('code').value = offered();
  show(subscribed && localStorage.getItem('linked') ? 'linked' : 'link');
  openApp();
}

el('link').addEventListener('submit', (event) => void link(event));
el('again').addEventListener('click', () => {
  // El del icono ya se ha gastado.
  el('code').value = '';
  show('link');
});
addEventListener('hashchange', openApp);
start().catch(() => show('unsupported'));
