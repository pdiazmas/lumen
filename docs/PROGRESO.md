# Progreso de LUMEN

Una fila por requisito: ID, estado (pendiente, en curso, hecho, bloqueado), rama, PR y fecha.
El estado de las tareas vive en el tablero de desarrollo; aquí está el detalle por requisito.
Al empezar una sesión, lee este archivo y continúa por la primera tarea sin terminar del tablero.

## Fase 0 · Cimientos

| ID     | Estado | Rama                         | PR  | Fecha      | Detalle                                                                                                                                                                                                                                                        |
| ------ | ------ | ---------------------------- | --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEC-02 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | CI en `.github/workflows/ci.yml`: semgrep (reglas propias en `security/semgrep/` y conjuntos p/typescript, p/nodejs, p/secrets), lint con reglas de seguridad y de fronteras entre pilares.                                                                    |
| SEC-04 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | Dependencias fijadas (`save-exact`, lockfile), gitleaks, osv-scanner (excepciones con caducidad en `osv-scanner.toml`), SBOM SPDX con syft y trivy sobre la imagen del servidor. `pnpm audit`: 0 altas ni críticas.                                            |
| SEC-38 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | `docker compose up` levanta Postgres 18, Redis 8, almacenamiento S3 (RustFS) y el servidor; probado en local con /v1/health correcto. Solo datos sintéticos; `.env.example` sin secretos.                                                                      |
| NFR-13 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | Tokens de `packages/ui/design/tokens.json` generados a código; prueba de contraste WCAG AA de todos los pares texto/fondo en ambos temas.                                                                                                                      |
| NFR-21 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | Los 19 componentes del sistema de diseño en `packages/ui` (más IconButton), con roles y etiquetas de accesibilidad, áreas táctiles de 44 px y escalado de texto del sistema. 37 pruebas.                                                                       |
| NFR-14 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | `packages/i18n` con es, ca y en (paridad de claves probada); `packages/contracts` con esquemas zod, errores y OpenAPI generado en `docs/api/openapi.json`; `packages/crypto` con libsodium y Signal (13 pruebas).                                              |
| TRV-18 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | `LUMEN_PILLARS` decide qué pilares entran en el binario (Metro sustituye los demás por un módulo vacío) y `@lumen/flags` decide en tiempo de ejecución (ciudades, grupos, interruptor de apagado). `pnpm pillars:verify` comprueba web e iOS con social,citas. |
| TRV-01 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | Esqueleto Expo Router: Bienvenida, Inicio (vacío), Ajustes de idioma y tema, barra de pilares en móvil y barra lateral en ordenador, tema oscuro por defecto y claro.                                                                                          |

## Tareas de la fase 0 en el tablero

| Tarea | Estado    | Nota                                                                                                                                                                                |
| ----- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| t001  | hecho     | Repositorio creado por Pau.                                                                                                                                                         |
| t002  | hecho     | Monorepo pnpm + Turborepo con apps/, core/, pillars/, packages/, infra/, security/, e2e/, docs/; AGENTS.md en la raíz.                                                              |
| t003  | bloqueada | Ramas main, test, alpha y beta creadas. Protegerlas en un repositorio privado exige GitHub Pro (unos 4 $/mes) o hacer público el repositorio: decide Pau. Pasos en `docs/RAMAS.md`. |
| t004  | hecho     | SEC-02, SEC-04.                                                                                                                                                                     |
| t005  | hecho     | SEC-38.                                                                                                                                                                             |
| t006  | hecho     | NFR-13, NFR-21.                                                                                                                                                                     |
| t007  | hecho     | NFR-14.                                                                                                                                                                             |
| t008  | hecho     | TRV-18.                                                                                                                                                                             |
| t009  | hecho     | TRV-01.                                                                                                                                                                             |

## Cómo comprobarlo

```sh
nvm use            # Node 24 (libsignal lo exige)
corepack enable && pnpm install
pnpm check         # formato, lint, compilación, tipos, pruebas y pilares
docker compose up  # entorno local
pnpm --filter @lumen/mobile start   # app en Expo
```
