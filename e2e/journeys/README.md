# Recorridos de extremo a extremo

Puertas de fase del QA de recorridos (AGENTS.md, sección 5). Cada recorrido levanta el servidor
entero sobre PGlite (identidad, pilares, mensajería, moderación y panel interno) y lo recorre por
HTTP como lo harían varias personas con la app, con el cliente de mensajería real (Olm en
WebAssembly). Nada de esto toca servicios de pago ni datos reales.

| Recorrido | Archivo                  | Qué comprueba                                                                                                            |
| --------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Social    | `social.journey.test.ts` | Perfil, seguir, publicar con foto, feed, me gusta y comentario con aviso, chat cifrado, denuncia, decisión y reclamación |
| Citas     | `citas.journey.test.ts`  | Alta verificada, perfil con consentimiento, Descubrir, match con aviso, chat cifrado, denuncia y decisión                |

```sh
pnpm --filter @lumen/journeys test
```

Los recorridos cruzados entre pilares (cita completa, primer empleo, cena de grupo…) se añaden aquí
con Banco, Trabajo y Comida en la fase 7. Las pruebas en un móvil de verdad con Maestro necesitan
una compilación de desarrollo con el módulo nativo `lumen-crypto` y un simulador; llegan con la guía
`docs/PROBAR.md` de la fase 6 (D-116).
