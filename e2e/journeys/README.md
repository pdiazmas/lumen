# Recorridos de extremo a extremo

Puertas de fase del QA de recorridos (AGENTS.md, sección 5). Cada recorrido levanta el servidor
entero sobre PGlite (identidad, pilares, mensajería, moderación y panel interno) y lo recorre por
HTTP como lo harían varias personas con la app, con el cliente de mensajería real (Olm en
WebAssembly). Nada de esto toca servicios de pago ni datos reales.

| Recorrido     | Archivo                   | Qué comprueba                                                                                                            |
| ------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Social        | `social.journey.test.ts`  | Perfil, seguir, publicar con foto, feed, me gusta y comentario con aviso, chat cifrado, denuncia, decisión y reclamación |
| Citas         | `citas.journey.test.ts`   | Alta verificada, perfil con consentimiento, Descubrir, match con aviso, chat cifrado, denuncia y decisión                |
| Banco         | `banco.journey.test.ts`   | Alta de cuenta, recarga, envío, petición pagada, transferencia a un IBAN, hucha, presupuesto, resumen y extracto         |
| Comida        | `comida.journey.test.ts`  | Buscar, guardar, pedir con la Cartera, seguimiento, cancelación con reembolso y reserva de mesa                          |
| Trabajo       | `trabajo.journey.test.ts` | «Primer empleo»: oferta de turno, candidatura, finalista, contrato firmado, turno cobrado en la Cartera y valoraciones   |
| Cena de grupo | `cena.journey.test.ts`    | Cruce Comida y Banco: reserva para tres, pedido pagado y cuenta dividida que cada persona paga                           |

```sh
pnpm --filter @lumen/journeys test
```

Las personas con cuenta de Banco y saldo salen de `bank.ts`. Las pruebas en un móvil de verdad con Maestro necesitan
una compilación de desarrollo con el módulo nativo `lumen-crypto` y un simulador; llegan con la guía
`docs/PROBAR.md` de la fase 6 (D-116).
