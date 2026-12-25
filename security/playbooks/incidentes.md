# Respuesta a incidentes (SEC-23)

Este plan sirve para cualquier incidente que afecte a la seguridad o a los datos de las personas:
acceso indebido, fuga, robo de cuentas en masa, caída por ataque o una vulnerabilidad explotada.

## 1. Detectar y declarar (minutos)

- Cualquier persona del equipo que vea algo raro lo declara en el canal de incidentes con hora,
  qué ha visto y dónde. Ante la duda, se declara.
- Quien está de guardia asume la coordinación y abre el registro del incidente: hora a hora, qué se
  sabe y qué se hace.

## 2. Contener (la primera hora)

- Poner en pausa el pilar afectado (TRV-18): panel interno → Activación por fases, con el motivo. Sin desplegar; tarda
  30 segundos como mucho y se quita en el mismo sitio.
- Cuentas afectadas: quien es dueño puede usar el Bloqueo de emergencia (NUC-25), que cierra las
  demás sesiones. El equipo no puede bloquear una cuenta ajena directamente: se restringe o se
  cierra con una decisión de moderación, que queda motivada y se puede reclamar.
- Rotar los secretos implicados (SEC-16). Un secreto filtrado se rota siempre: se crea el nuevo en
  el proveedor, se cambia en Render → Environment y, cuando el servidor nuevo responde, se anula el
  viejo. Se pueden rotar la clave de Brevo, la de Twilio, las de S3, la contraseña de la base y
  `DEV_OUTBOX_KEY`.
- **Las `*_MASTER_KEY` no se rotan así**: con otra clave no se lee lo ya cifrado y el servidor se
  niega a arrancar. Si se filtra una, poner en pausa y volver a cifrar los datos con un cambio
  preparado y probado antes.
- El panel no está publicado. Se abre desde un ordenador contra el servidor online con
  `NEXT_PUBLIC_API_URL=https://DOMINIO pnpm --filter @lumen/admin dev`.
- Guardar pruebas antes de tocar nada: logs, registro del personal, instantánea de la base.

## 3. Valorar y notificar

- Si hay datos personales afectados, avisar al DPO en el momento. Él decide y notifica a la Agencia
  Española de Protección de Datos en un máximo de **72 horas** desde que se supo (RGPD, art. 33).
- Si el riesgo para las personas es alto, avisarlas sin demora con qué ha pasado, qué datos y qué
  pueden hacer (art. 34), por la app y por su contacto.
- El CISO informa a dirección y decide si hay que avisar a otras autoridades o socios.

## 4. Erradicar y recuperar

- Corregir la causa con el proceso normal de PR (puertas de la sección 2 de AGENTS.md), con
  revisión de AppSec.
- Restaurar desde copias si hace falta (SEC-24) y comprobar que todo funciona antes de reabrir.

## 5. Aprender (en dos semanas)

- Informe posterior sin culpables: cronología, causa, qué funcionó, qué no y acciones con
  responsable y fecha. Se guarda en `security/reviews/`.
- Actualizar el modelo de amenazas afectado y, si falta, añadir una prueba que lo habría detectado.

## Simulacros

Un simulacro cada trimestre con un caso distinto (fuga de un secreto, robo de cuentas, caída). El
primero, antes del lanzamiento.
