# Requisitos no funcionales (NFR-01 a NFR-21)

Estado de cada requisito en la versión de prueba (Social y Tienda), cómo se mide y qué falta. Lo que
solo se puede cumplir pagando (alojamiento con redundancia, cuentas de las tiendas) queda indicado
con su coste. Medido el 21-12-2026 (t036).

| ID     | Requisito                         | Estado    | Cómo se cumple o se mide                                                                                                                                                                                        |
| ------ | --------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-01 | Disponibilidad de Banco (99,9 %)  | no aplica | Banco no está en la versión de prueba (fase 7).                                                                                                                                                                 |
| NFR-02 | Disponibilidad del resto (99,5 %) | pendiente | `/v1/health`, healthcheck del contenedor y alerta `ServidorCaido`. Cumplirlo exige alojamiento con dos zonas y base gestionada: ver coste abajo.                                                                |
| NFR-03 | API p95 < 300 ms                  | hecho     | `apps/server/src/performance/latency.e2e.test.ts`: 40 personas, 160 peticiones por ruta. p95 de 5 a 29 ms (cuenta, inicio, avisos, feed, perfil, explorar) y sin fallos con 16 a la vez. Alerta `LatenciaAlta`. |
| NFR-04 | Arranque < 2 s                    | en curso  | La app cuenta cada arranque como rápido o lento (`app.arranque-rapido` / `app.arranque-lento`, con consentimiento). La cifra real en un iPhone se toma en t038.                                                 |
| NFR-05 | TLS y cifrado en reposo           | en curso  | HSTS y TLS en el proxy; campos sensibles de Citas y adjuntos cifrados (SEC-15); copias cifradas. El cifrado de disco lo da el proveedor al desplegar.                                                           |
| NFR-06 | Autenticación fuerte              | en curso  | Cambios de seguridad con passkey o código (NUC-03, NUC-04). Pagos con PSD2 llegan con Banco (fase 7).                                                                                                           |
| NFR-07 | Auditoría inmutable               | en curso  | Registro encadenado y de solo añadir del personal (t032). El de operaciones financieras llega con el libro contable (fase 7).                                                                                   |
| NFR-08 | Base de datos por pilar           | hecho     | Una base por módulo (`infra/postgres/init.sql`) y `lumen_ledger` aparte.                                                                                                                                        |
| NFR-09 | Nada cruza de modo sin permiso    | hecho     | Permisos de cruce por modo (t013) y cruces de pilar con consentimiento.                                                                                                                                         |
| NFR-10 | Datos en la UE                    | pendiente | Requisito para elegir proveedor al desplegar (región UE). No hay despliegue en la versión de prueba.                                                                                                            |
| NFR-11 | Escala por pilar                  | en curso  | Monolito modular con bases separadas: cada pilar puede salir a su servicio sin tocar los demás. Métricas por área para decidir cuándo.                                                                          |
| NFR-12 | Métricas, trazas y alertas        | hecho     | Prometheus en un puerto interno (`METRICS_PORT`) con duración y errores por área; alertas en `infra/observability/alerts.yml`; registros pino con id de petición.                                               |
| NFR-13 | WCAG 2.1 AA                       | hecho     | Contraste de tokens probado; `pnpm design:check` exige rol y etiqueta en todo lo pulsable. Salvedad: con la letra del sistema al máximo, los botones crecen hasta el 140 %.                                     |
| NFR-14 | es, ca, en                        | hecho     | Paridad de claves probada.                                                                                                                                                                                      |
| NFR-15 | Cobertura y recorridos            | en curso  | Recorridos de Social y Citas en `e2e/journeys`. El 80 % de Banco y los recorridos cruzados llegan en la fase 7.                                                                                                 |
| NFR-16 | Copias diarias y restauración     | hecho     | `pnpm --filter @lumen/server backup` (copia cifrada de cada base) y `backup:check` (restaura en bases temporales y compara tablas y filas). Programarlas es parte del despliegue.                               |
| NFR-17 | Descarga < 60 MB                  | en curso  | JavaScript y recursos: 11,1 MB en iOS (27-12, sin libsodium ni los idiomas de zod) con un presupuesto de 12 MB que comprueba `pnpm pillars:verify`. La parte nativa se mide al compilar en Mac (t038).          |
| NFR-18 | Batería y ahorro de datos         | en curso  | «Ahorro de datos» en Ajustes: los vídeos no se descargan hasta pulsarlos. La batería se mide en el iPhone (t038).                                                                                               |
| NFR-19 | Compatibilidad                    | hecho     | Expo SDK 58: iOS 16.4 o superior (D-120) y Android 7 o superior. Web: navegadores actuales.                                                                                                                     |
| NFR-20 | LCP < 2,5 s, INP < 200 ms         | hecho     | `pnpm web:perf`: LCP 2,2 s e INP 32 ms con CPU ×4 y 4G (eran 3,2 s). Cifrado y llamadas ya no se descargan en la web.                                                                                           |
| NFR-21 | Solo el sistema de diseño         | hecho     | `pnpm design:check` en el CI: sin colores ni fuentes a mano en las pantallas.                                                                                                                                   |

## Cómo medir

- API: `pnpm --filter @lumen/server test -- src/performance`.
- Tamaño y pilares: `pnpm pillars:verify`.
- Web: `pnpm web:perf` (necesita Chromium de Playwright).
- Diseño y accesibilidad: `pnpm design:check`.
- Copias: `BACKUP_DATABASE_URL`, `BACKUP_KEY` y `BACKUP_DIR` en el entorno, luego `pnpm --filter @lumen/server backup` y `backup:check`. Las herramientas `pg_dump` y `pg_restore` deben ser de la misma versión que el servidor.

## Lo que costaría

| Para                          | Qué                                                     | Coste aproximado        |
| ----------------------------- | ------------------------------------------------------- | ----------------------- |
| NFR-02, NFR-05, NFR-10        | Servidor y PostgreSQL gestionado en una región de la UE | 30 a 80 € al mes        |
| NFR-02 al 99,5 %              | Segunda zona y réplica de la base                       | El doble de lo anterior |
| NFR-16 fuera del servidor     | Almacenamiento de las copias en otra región             | 1 a 5 € al mes          |
| NFR-04, NFR-17, NFR-18 reales | Compilar y medir en iPhone con TestFlight               | 99 € al año (Apple)     |
