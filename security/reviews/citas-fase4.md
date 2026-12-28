# Revisión de AppSec · pilar Citas (fase 4)

Revisión de seguridad de todo el pilar, como pide la puerta de la fase 4. Cubre `pillars/citas/`, `apps/server/src/citas/` y `apps/mobile/src/pillars/citas/`, más el chat de Citas en la mensajería del Núcleo.

- Fecha: 2026-12-21
- Método: lectura de código ruta a ruta y servicio a servicio contra las reglas de la sección 2 de AGENTS.md y el modelo de amenazas `security/threat-models/citas.md`, con las pruebas del pilar, del servidor y de la app como evidencia.
- Límite: la hace el mismo sistema de agentes que escribió el código. La regla 11 pide que la confirme una persona o un revisor independiente antes de la puerta de lanzamiento (y el pentest de SEC-25).

## Hallazgos

| #   | Gravedad | Hallazgo                                                                                                                                                                      | Estado                                                                                                                                                                                                                      |
| --- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Alta     | Género, intención y preferencias se guardaban en claro, y las fotos y notas de voz también en el almacenamiento. La regla del equipo y SEC-15 piden cifrado a nivel de campo. | Corregido. Ahora se cifran con XChaCha20-Poly1305 y una clave propia de Citas (`CITAS_MASTER_KEY`), y cada valor va ligado a su cuenta o archivo. Pruebas: «cifrado a nivel de campo (SEC-15)» en `profiles.test.ts`. D-90. |
| 2   | Alta     | Se trataban datos de orientación sexual sin consentimiento explícito (RGPD art. 9.2.a).                                                                                       | Corregido. Hay una casilla desmarcada al crear el perfil, el servidor rechaza el alta sin ella y se guardan la fecha y la versión del texto. D-91.                                                                          |
| 3   | Media    | El detalle y los mensajes adjuntos a una denuncia se guardaban en claro, aunque esos mensajes vienen de un chat cifrado de extremo a extremo.                                 | Corregido. Se cifran con la clave de Citas y solo los lee el servicio de moderación (`safety.evidence`). D-92.                                                                                                              |
| 4   | Media    | El cambio de plan es una compra simulada: cualquiera puede pasar a Premium sin pagar.                                                                                         | Aceptado en beta (coste cero, D-89). Antes de `main`, la compra la tiene que confirmar el servidor con el recibo de la tienda (t034).                                                                                       |
| 5   | Baja     | La clave maestra llega por variable de entorno, sin rotación.                                                                                                                 | Abierto. Hay que pasar a un KMS o HSM con rotación (SEC-16) antes del lanzamiento. Ya está en la evaluación de impacto.                                                                                                     |
| 6   | Baja     | Los datos de Citas no salen en «Descargar mis datos».                                                                                                                         | Abierto (portabilidad). Está en la evaluación de impacto.                                                                                                                                                                   |

## Comprobaciones sin hallazgos

- **Autorización (SEC-11).** Las 23 rutas de Citas pasan por la autenticación global y por el interruptor del pilar (`PillarRoute('citas')`, apagado = 404). Cada servicio comprueba en el servidor:
  - que hay identidad verificada;
  - que el perfil es propio;
  - que no hay bloqueo, ni ocultación, ni pausa.
    Un recurso ajeno o invisible responde 404, nunca 403, para no confirmar que existe.
- **Validación (SEC-12).** Todos los cuerpos pasan por esquemas zod estrictos de `@lumen/contracts` y los ids por `IdParam`.
- **Límites.** Cada ruta lleva su límite por hora además del general. Fotos de 15 MB, notas de voz de 5 MB y 30 s, y 5.000 teléfonos como máximo.
- **Consultas.** Todas van por drizzle, parametrizadas, sin SQL concatenado.
- **Logs.** Ni el pilar ni sus controladores registran datos de Citas.
- **Metadatos (SEC-31).** Fotos y audios se recodifican antes de cifrarlos y guardarlos.
- **Ubicación.** Se redondea en el móvil y en el servidor y nunca se devuelve.
- **Chat (SEC-18).** Va por la mensajería del Núcleo con libsignal. Las reglas de Citas (solo con match, ofensas, fotos ocultas) se aplican en el móvil.
- **Móvil (SEC-05).** La cita en curso se guarda en el llavero. Las notificaciones no dicen ni con quién ni dónde. Las fotos se piden con la sesión en la cabecera, nunca en la dirección.
- **Aislamiento (regla 6).** El pilar solo habla con la identidad por `IdentityPort` y no importa otros pilares, lo que comprueban el lint y `pillars:verify`.
- **Criptografía (regla 7).** Solo `@lumen/crypto`. Semgrep prohíbe `node:crypto` fuera de ella.

## Veredicto

Con los hallazgos 1 a 3 corregidos en este PR, no quedan hallazgos críticos ni altos abiertos en el pilar. Los 4 a 6 tienen dueño y fecha: antes de que Citas llegue a `main`.
