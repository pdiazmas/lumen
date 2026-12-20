# Modelo de amenazas · Cimientos (SEC-01, STRIDE)

Alcance: monorepo, CI, servidor base, app base, cripto base y entorno local. Sin datos reales.

| Amenaza                  | Ejemplo                         | Mitigación en fase 0                                                                                              |
| ------------------------ | ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Suplantación             | Llamar a la API sin identidad   | AuthGuard global con verificador que lo deniega todo; solo `/v1/health` y `/v1/flags/pillars` son públicos.       |
| Manipulación             | Cuerpos o parámetros maliciosos | Validación estricta con zod (`strict`), límite de cuerpo 100 kb, consultas parametrizadas obligatorias (semgrep). |
| Manipulación             | Dependencia comprometida        | Versiones exactas, lockfile, acciones fijadas por SHA, osv-scanner, SBOM, trivy.                                  |
| Repudio                  | Acciones sin rastro             | Logs estructurados con X-Request-Id (pino).                                                                       |
| Divulgación              | Datos sensibles en logs         | Redacción de cabeceras de autorización, cookies y cuerpos; solo se registra la ruta.                              |
| Divulgación              | Secretos en el repositorio      | `.env` ignorado, gitleaks en CI, solo `.env.example`.                                                             |
| Divulgación              | Cifrado casero                  | Solo `packages/crypto` (libsodium, Signal); lint y semgrep prohíben `node:crypto` fuera de él.                    |
| Divulgación              | Pilar no público en el binario  | `LUMEN_PILLARS` y verificación automática del binario web e iOS.                                                  |
| Denegación de servicio   | Ráfagas de peticiones           | Throttler global (120/min por defecto); zod parcheado contra colecciones enormes.                                 |
| Elevación de privilegios | Contenedor como root            | Imagen del servidor con usuario `node`, multietapa, sin herramientas de compilación.                              |
| Elevación de privilegios | Cabeceras laxas                 | helmet con CSP `default-src 'none'`, HSTS, `no-store`, Permissions-Policy y CORS cerrado.                         |

Pendiente: protección de ramas (t003, bloqueada por coste).
