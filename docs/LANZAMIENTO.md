# Lo que haría falta para publicar LUMEN

La versión de prueba (rama `test`) no cuesta nada: corre en tu Mac, con proveedores simulados y datos
de prueba (`docs/PROBAR.md`). Para publicarla en las tiendas con Social y Tienda (D-296) haría falta lo de esta
lista. Nada está contratado: cada punto lo decides tú.
No se publica nada hasta tener hecha la prueba de seguridad externa.

Los precios son aproximados, de diciembre de 2026, sin IVA. Compruébalos antes de contratar.

## 1. Cuentas y registros

| Qué                          | Para qué                                                      | Coste aproximado                            |
| ---------------------------- | ------------------------------------------------------------- | ------------------------------------------- |
| Apple Developer Program      | Publicar en la App Store, TestFlight, push, passkeys, CallKit | 99 € al año                                 |
| Google Play Console          | Publicar en Google Play, Play Integrity                       | 25 $ una vez                                |
| Dominio (`lumen.app` u otro) | Enlaces, passkeys, correo y páginas legales                   | 15 a 60 € al año                            |
| Marca en la OEPM o la EUIPO  | Proteger el nombre «Lumen» (antes, comprobar que está libre)  | Unos 150 € (OEPM) o 850 € (EUIPO) por clase |
| Sociedad y alta fiscal       | Titular de las cuentas, de los cobros y de los contratos      | Según gestoría                              |

## 2. Proveedores reales (sustituyen a los simulados)

Los códigos por correo (Brevo) y por SMS (Twilio) ya son reales en la versión online: `docs/ALOJAMIENTO.md`.

| Simulado hoy                  | Real                                          | Coste aproximado                                                                           |
| ----------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Planes de prueba (códigos)    | Envío de SMS y correo para los códigos        | 0,05 a 0,10 € por SMS en España; correo con plan gratuito                                  |
| Verificación de identidad     | Proveedor de KYC con documento, selfie y edad | 1 a 2 € por verificación                                                                   |
| Tienda de compras simulada    | Compras dentro de la app de Apple y Google    | Comisión del 15 al 30 % de cada suscripción                                                |
| Cobros de la Tienda simulados | Stripe Connect (D-297, `docs/ALOJAMIENTO.md`) | 1,5 % + 0,25 € por pago con tarjeta europea normal, y 2 € al mes por cada tienda que cobre |
| Sin notificaciones push       | APNs (con la cuenta de Apple) y FCM           | Gratis                                                                                     |

## 3. Servidores (en la Unión Europea, NFR-10)

| Qué                                             | Requisito      | Coste aproximado            |
| ----------------------------------------------- | -------------- | --------------------------- |
| Servidor y PostgreSQL gestionado                | NFR-02, NFR-05 | 30 a 80 € al mes            |
| Segunda zona y réplica de la base (99,5 %)      | NFR-02         | El doble de lo anterior     |
| Almacenamiento de fotos, vídeos y copias        | NFR-16, SEC-24 | 5 a 20 € al mes             |
| Servidor de llamadas (LiveKit autoalojado)      | MSG-17         | 10 a 40 € al mes            |
| Cortafuegos y anti-DDoS                         | SEC-13         | Plan gratuito de Cloudflare |
| Gestor de secretos y claves en HSM              | SEC-16         | Unos euros al mes por clave |
| Métricas y alertas (Prometheus o plan gratuito) | NFR-12         | Gratis a 20 € al mes        |

## 4. Seguridad (detalle en `docs/SEGURIDAD.md`)

| Qué                                               | Requisito      | Coste aproximado                         |
| ------------------------------------------------- | -------------- | ---------------------------------------- |
| Pentest externo antes del lanzamiento             | SEC-25         | 5.000 a 15.000 €                         |
| Atestación de la app (App Attest, Play Integrity) | SEC-06         | Incluido en las cuentas de desarrollador |
| SIEM y vigilancia 24/7                            | SEC-22, SEC-23 | Proveedor gestionado o equipo propio     |
| Detección de duplicado de SIM                     | SEC-09         | API de operadoras, por consulta          |
| Llaves de seguridad físicas del personal          | SEC-21, TRV-22 | Unos 50 € por llave, dos por persona     |

## 5. Legal y cumplimiento

| Qué                                                                           | Requisito   | Coste aproximado                      |
| ----------------------------------------------------------------------------- | ----------- | ------------------------------------- |
| Términos, privacidad y normas definitivos (hoy son borradores, D-108)         | CUM, TRV-16 | 1.500 a 5.000 € con una asesoría      |
| Titular, dirección y correo de contacto en `/legal` y al entrar               | CUM, TRV-16 | Lo dice Pau; sin coste                |
| Evaluación de impacto de Citas (datos sensibles)                              | CUM, SEC-15 | Incluido en la asesoría o DPO externo |
| Datos de quienes venden: modelo 238 (DAC7) y comprobación de su negocio (DSA) | CUM, TIE    | Asesoría fiscal                       |
| Delegado de protección de datos (DPO) externo                                 | CUM         | 100 a 300 € al mes                    |

## 6. Personas

- **Moderación:** alguien que revise la cola del panel interno a diario (TRV-07, DSA).
- **Soporte:** alguien que conteste los casos de Ayuda.
- **Guardia de incidentes:** quién responde fuera de horas (`security/playbooks/incidentes.md`).

## Mínimo para una beta cerrada con TestFlight

Si quieres que otras personas la prueben antes del lanzamiento, lo mínimo es: cuenta de Apple
(99 €/año), un servidor en la UE (30 a 80 €/mes), un dominio y SMS reales (unos céntimos por alta). El
resto se puede dejar simulado mientras sea una beta cerrada con personas de confianza.
