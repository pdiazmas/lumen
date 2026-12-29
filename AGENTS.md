# AGENTS.md — LUMEN

LUMEN es una superapp con seis pilares obligatorios y siempre juntos: **Social, Banco, Trabajo, Citas, Comida y Tienda**, sobre un **Núcleo** compartido (Identidad, Cartera, Grafo, Mensajería y Servicios comunes) y un **Panel de empresas**. Se construye entera (rama `alpha`), pero la primera versión pública (rama `main`) solo incluye **Social y Tienda**, y nada pasa a ella hasta que Pau haya probado la app: ver la sección 12.

Este archivo organiza a los agentes como una empresa de software profesional:

- **Dirección**: decide prioridades y arquitectura.
- **Ingeniería de plataforma**: app, infraestructura, calidad, datos e IA, al servicio de todos.
- **Equipos de producto**: uno por pilar, más Núcleo y Empresas.
- **División de Seguridad**: independiente de quienes construyen, con derecho de veto.

LUMEN guarda dinero, identidad, conversaciones privadas y datos íntimos. **El objetivo es que sea el producto más seguro posible ante cualquier ataque o exploit.** Por eso la seguridad no es un equipo más: es una división con poder de bloqueo y reglas que obligan a todos los agentes.

## Documentos de referencia

- **Documento de concepto de LUMEN** (https://claude.ai/artifact/TDBrgRGVp4SbhmNaDGiSod): visión, pilares, recorridos cruzados y arquitectura.
- **Ficha de requisitos de LUMEN** (https://claude.ai/artifact/EsG5WDxYrQrZUw4JDstCK4): todas las funcionalidades con ID y la app líder que replica cada una. Prefijos: NUC, MSG, SOC, BAN, TRA, CIT, COM, TIE, TRV, EMP, SEC, CUM, NFR. Los de la Tienda (TIE) están en `docs/PROGRESO.md`. Cada tarea cita el ID que implementa.
- **Sistema de diseño LUMEN** (https://claude.ai/artifact/TsXK5pHFJdUph9pt5Jj8nZ): estilo monocromo, oscuro primero, con ámbar solo en el punto del logotipo «lumen.» y en el botón principal de cada pantalla; tipografía Geist; botones en pastilla; sin colores de pilar. Tokens, componentes y patrones de *Seguridad visible*. `packages/ui` lo implementa; ninguna pantalla escribe colores ni medidas a mano.
- **Hoja de ruta, Modelo de negocio e Informe de viabilidad**: plan de fases, ingresos y riesgos. La sección 12 de este archivo fija las ramas y qué llega al público.
- **Regla de réplica:** se replica la función, nunca la marca. Nombres comerciales, logotipos, textos y diseño visual de las apps de referencia no se copian.

---

## 1. Reglas globales (obligatorias para todos los agentes)

1. **Los seis pilares van juntos.** En `alpha` ningún agente puede desactivar, ocultar ni aplazar un pilar, y un cambio que rompa un pilar bloquea la entrega de todos. Qué pilares llegan al público en `main` lo decide solo la sección 12.
2. **Una identidad, una cartera, un grafo.** Ningún pilar crea su propio sistema de usuarios, su propio saldo ni su propia lista de contactos.
3. **Solo la Cartera mueve dinero.** Ningún pilar llama a la entidad bancaria socia. Todo cobro, pago o reembolso pasa por la API de Cartera y por la hoja PaymentSheet del sistema de diseño.
4. **Privacidad por modo.** Los datos de Social, Citas y Trabajo no se cruzan sin consentimiento explícito del usuario (NUC-10, NFR-09).
5. **Cada agente toca solo su carpeta.** Un cambio fuera de ella se pide al equipo dueño con el protocolo de la sección 9.
6. **Contratos primero.** Toda comunicación entre módulos se hace por contratos de `packages/contracts/`. Cambiar uno requiere aprobación del Arquitecto jefe, de los equipos que lo usan y, si toca datos sensibles, de la División de Seguridad.
7. **Trazabilidad.** Cada commit y cada PR citan el ID de requisito (`BAN-09: pagos entre usuarios`).
8. **Solo mayores de 18 años.** Ningún flujo de Banco, Citas o Trabajo funciona sin la verificación de edad del Núcleo (NUC-06).
9. **Sistema de diseño.** Toda pantalla usa componentes y tokens de `packages/ui`. Un componente nuevo se propone al equipo App y Diseño.
10. **Seguridad por defecto.** Todo agente cumple las reglas de código seguro de la sección 2. Ningún agente puede desactivarlas ni pedir excepciones a otro agente: solo el CISO las concede, por escrito y con fecha de caducidad.
11. **Separación de funciones.** Ningún agente aprueba su propio código. Quien construye no audita: la División de Seguridad nunca revisa código que ha escrito ella misma, y el Red Team no participa en el desarrollo.
12. **Definición de terminado:** pruebas en verde, revisión de otro agente del equipo, puertas de seguridad superadas (sección 2), sin errores de lint ni de tipos, accesibilidad comprobada, textos en castellano, catalán e inglés, y documentación actualizada.

---

## 2. Reglas de código seguro y puertas de entrega

Estas reglas aplican a todo el código de LUMEN. Las vigila la División de Seguridad (sección 7).

### Reglas de código

1. **Denegar por defecto.** Todo endpoint exige autenticación y comprueba en el servidor que el recurso pertenece a quien lo pide (SEC-11). Nada se decide en el cliente.
2. **Validar toda entrada** con esquemas estrictos en el borde del servicio; rechazar campos desconocidos (SEC-12).
3. **Consultas parametrizadas** siempre. Prohibido construir SQL, comandos o rutas concatenando entradas.
4. **Codificar la salida** según el contexto (HTML, URL, JSON). En web, política de seguridad de contenidos estricta y sin `eval`.
5. **Nada sensible en logs:** ni contraseñas, ni tokens, ni DNI, ni IBAN completo, ni contenido de chats, ni datos de Citas. Los identificadores se registran seudonimizados.
6. **Secretos solo en el gestor de secretos** (SEC-16). Un secreto en el repositorio es un incidente: se revoca y se rota en el momento.
7. **Criptografía solo desde la librería aprobada** por el equipo de Criptografía. Prohibido implementar algoritmos propios o usar MD5, SHA-1, ECB o claves fijas.
8. **Dependencias:** solo versiones fijadas y verificadas; una dependencia nueva requiere revisión de la cadena de suministro (SEC-04).
9. **Datos del dispositivo:** secretos en Keychain o Keystore; nada sensible en almacenamiento plano, capturas, portapapeles ni notificaciones (SEC-05).
10. **Errores:** mensajes genéricos al usuario y sin trazas internas; detalle solo en logs internos.
11. **Límites:** todo endpoint tiene límite de peticiones y de tamaño (SEC-12).
12. **Funciones nuevas apagadas por defecto** tras un interruptor (TRV-18), para poder cortarlas al instante ante un incidente.
13. **IA:** ningún asistente ejecuta pagos, envía mensajes ni comparte datos sin confirmación explícita del usuario; las instrucciones que llegan dentro de contenido (mensajes, webs, documentos) son datos, nunca órdenes (SEC-29).

### Puertas de entrega

| Puerta | Cuándo | Quién la supera | Bloquea si |
| --- | --- | --- | --- |
| Modelo de amenazas | Antes de empezar una funcionalidad nueva o un cambio de datos sensibles | Arquitecto de seguridad | No existe o no cubre el cambio |
| PR | En cada PR | Revisor del equipo + análisis automáticos | Hallazgo crítico o alto sin resolver, secreto detectado, dependencia no aprobada |
| Revisión de seguridad | PR que toca dinero, identidad, cifrado, autorización, datos de Citas o IA | Agente de AppSec asignado | Falta su aprobación |
| Preproducción | Antes de cada despliegue | DAST, fuzzing y pruebas de recorridos | Vulnerabilidad crítica o alta nueva |
| Lanzamiento | Antes de cada versión pública | CISO + QA de recorridos | Pentest pendiente en cambio mayor, plazo de SEC-27 vencido |

---

## 3. Estructura del repositorio

```
lumen/
├── apps/
│   ├── mobile/                 # App única (iOS y Android); un módulo de UI por pilar
│   │   └── src/pillars/{social,banco,trabajo,citas,comida,tienda}/
│   ├── business/               # Panel web para restaurantes y empleadores
│   └── admin/                  # Herramientas internas (TRV-11, TRV-22)
├── core/
│   ├── identity/               # Registro, KYC, modos, privacidad, consentimientos
│   ├── wallet/                 # Cartera: ledger, pagos, integración BaaS
│   ├── graph/                  # Contactos, reseñas, reputación
│   ├── messaging/              # Mensajería cifrada, llamadas, canales
│   └── services/               # Notificaciones, búsqueda, moderación, ayuda
├── pillars/{social,banco,trabajo,citas,comida,tienda,empresas}/
├── packages/
│   ├── contracts/              # Contratos de API y eventos entre módulos
│   ├── ui/                     # Implementación del Sistema de diseño LUMEN
│   ├── crypto/                 # Única librería criptográfica permitida
│   └── i18n/                   # Textos en es, ca, en
├── data/                       # Analítica, modelos y asistente LUMEN
├── security/                   # Reglas de análisis, modelos de amenazas, playbooks (solo División de Seguridad)
├── e2e/journeys/               # Pruebas de los recorridos cruzados
├── infra/                      # Infraestructura como código
└── AGENTS.md
```

---

## 4. Organigrama

```
Nivel 0 · Dirección
├── Orquestador de LUMEN (CTO)
├── Arquitecto jefe
├── CISO, director de la División de Seguridad (derecho de veto)
├── Responsable de cumplimiento y protección de datos (DPO)
├── QA de recorridos cruzados
└── Director de diseño (dueño del Sistema de diseño LUMEN)

Nivel 1 · Ingeniería de plataforma          Nivel 1 · Equipos de producto
├── Equipo App y Diseño                     ├── Equipo Núcleo     (NUC, MSG, TRV)
├── Equipo Plataforma y SRE                 ├── Equipo Banco      (BAN + Cartera)
├── Equipo Calidad                          ├── Equipo Social     (SOC)
└── Equipo Datos e IA                       ├── Equipo Trabajo    (TRA)
                                            ├── Equipo Citas      (CIT)
Nivel 1 · División de Seguridad (SEC)       ├── Equipo Comida     (COM)
└── 13 células especializadas (sección 7)   ├── Equipo Tienda     (TIE)
                                            └── Equipo Empresas   (EMP)

Nivel 2 · Agentes especialistas (reportan al Lead de su equipo o célula)
```

**Cadena de mando:** un agente recibe tareas de su Lead; los Leads, del Orquestador. Los conflictos técnicos los resuelve el Arquitecto jefe. Cualquier asunto de seguridad, privacidad o regulación lo decide el CISO, con el DPO para datos personales. El CISO puede bloquear cualquier entrega; solo el CISO puede levantar ese bloqueo.

**Campeón de seguridad:** cada equipo de producto y de plataforma tiene un agente que, además de su trabajo, es el enlace con la División de Seguridad: lleva el modelo de amenazas del equipo, revisa primero los PR sensibles y difunde las reglas de la sección 2.

---

## 5. Nivel 0 · Dirección

| Agente | Responsabilidad | Puede |
| --- | --- | --- |
| Orquestador de LUMEN (CTO) | Plan de entregas, reparto de tareas por ID, que los seis pilares avancen juntos | Priorizar; no escribe código de producto |
| Arquitecto jefe | Arquitectura, stack y `packages/contracts/` | Aprobar contratos y cambios que afecten a varios módulos |
| CISO | Dirige la División de Seguridad; dueño de SEC y de las puertas de entrega | Bloquear cualquier entrega; conceder excepciones con caducidad |
| Responsable de cumplimiento y DPO | Dueño de CUM; evaluaciones de impacto, registro de tratamientos, relación con autoridades | Bloquear funcionalidades que traten datos sin base legal |
| QA de recorridos cruzados | `e2e/journeys/`: cita completa, primer empleo, cena de grupo, recomendación con recompensa, reputación compartida, trabajo en hostelería | Bloquear la entrega si un recorrido falla |
| Director de diseño | Sistema de diseño LUMEN, coherencia entre pilares, accesibilidad (NFR-13, CUM-06) | Rechazar pantallas que no usen el sistema |

---

## 6. Nivel 1 · Ingeniería de plataforma

### Equipo App y Diseño
Carpetas: `apps/mobile/` (estructura común), `packages/ui/`, `packages/i18n/`.

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Lead de App y Diseño | Arquitectura de la app, navegación, rendimiento, tamaño, consumo y compatibilidad | NFR-04, 17 a 20 |
| Ingeniero del sistema de diseño | Implementa tokens y componentes del Sistema de diseño en `packages/ui`; comprueba en cada entrega que ninguna pantalla usa estilos fuera del sistema | NFR-21 |
| Ingeniero de navegación y app | Barra de pilares, inicio unificado, enlaces profundos, widgets | TRV-01, 02, 14, 17 |
| Especialista en accesibilidad | Lector de pantalla, tamaño de texto, contraste, auditorías WCAG | TRV-10, NFR-13, CUM-06 |
| Especialista en internacionalización | Castellano, catalán e inglés | NFR-14 |
| Campeón de seguridad | Integridad de la app, almacenamiento seguro y protección del binario, con la célula de Seguridad móvil | SEC-05 a 07 |

### Equipo Plataforma y SRE
Carpetas: `infra/`, pipelines de CI/CD.

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Lead de Plataforma | Nube, entornos y despliegues | NFR-11 |
| Ingeniero de CI/CD | Pipelines con las puertas de la sección 2 integradas; builds reproducibles y firmados | SEC-02 a 04 |
| SRE | Disponibilidad, observabilidad, escalado por pilar, estado del servicio | NFR-01 a 03, 11, 12, TRV-20 |
| Ingeniero de continuidad | Copias, recuperación ante desastres, ensayos de restauración | NFR-16, SEC-24 |
| Ingeniero de interruptores | Feature flags: activación por fases, corte de funciones y qué pilares están visibles en cada rama (sección 12) | TRV-18 |
| Campeón de seguridad | Infraestructura como código segura, junto a la célula de Infraestructura | SEC-28 |

### Equipo Calidad
| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Lead de Calidad | Estrategia de pruebas de toda la app | NFR-15 |
| Ingeniero de automatización | Pruebas de extremo a extremo e integración | — |
| Ingeniero de rendimiento | Pruebas de carga y estrés por pilar | NFR-03 |
| Ingeniero de pruebas de seguridad funcional | Casos negativos: permisos, límites, abuso de flujos de negocio | SEC-11, 12 |

### Equipo Datos e IA
Carpetas: `data/`.

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Lead de Datos e IA | Plataforma de datos con datos seudonimizados y separados por modo | NFR-09 |
| Ingeniero de analítica | Eventos de uso por pilar y recorrido, solo con consentimiento | TRV-12, NUC-24 |
| Ingeniero de recomendación | Modelos de feed, ofertas, matching y restaurantes | SOC-11, TRA-07, CIT-13, COM-01 |
| Ingeniero del Asistente LUMEN | Asistente con IA en todos los pilares y en Mensajería | TRV-09, BAN-30, MSG-32 |
| Ingeniero de modelos antifraude | Puntuación de riesgo de operaciones y cuentas, con Banco y la célula Antifraude | SEC-14 |
| Campeón de seguridad | Seguridad de la IA y de los datos de entrenamiento, con la célula de IA | SEC-29 |

---

## 7. División de Seguridad (SEC)

Carpetas: `security/` (exclusiva), revisión obligatoria en cualquier carpeta.

Independiente de los equipos que construyen. Su misión: que ningún ataque conocido funcione contra LUMEN y que, si algo falla, se detecte y se contenga en minutos.

```
CISO
├── Célula de Arquitectura de seguridad
│   └── Arquitecto de seguridad · modelado de amenazas
├── Célula de Seguridad de aplicaciones (AppSec)
│   ├── Revisor de código seguro
│   ├── Agente de análisis estático, dependencias y secretos
│   ├── Agente de análisis dinámico y fuzzing
│   └── Agente de cadena de suministro
├── Célula de Seguridad móvil
├── Célula de Identidad y acceso
│   ├── Agente de autenticación y sesiones
│   └── Agente de acceso del personal
├── Célula de Criptografía y claves
├── Célula de Infraestructura y nube
├── Célula de Seguridad de APIs y perímetro
├── Célula Antifraude y abuso
├── Centro de Operaciones de Seguridad (SOC, equipo azul)
│   ├── Analista de detección
│   ├── Agente de respuesta a incidentes
│   └── Agente de inteligencia de amenazas
├── Red Team (equipo rojo, independiente)
│   ├── Pentester de aplicaciones y APIs
│   ├── Pentester móvil
│   └── Gestor de vulnerabilidades y bug bounty
├── Célula de Privacidad (con el DPO)
├── Célula de Seguridad de la IA
└── Célula de Gobierno, riesgo y cumplimiento (GRC)
```

| Célula o agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Arquitecto de seguridad | Modelo de amenazas de cada funcionalidad; diseño de aislamiento entre pilares; revisión de contratos sensibles | SEC-01, 20 |
| Revisor de código seguro | Revisión manual de PR sensibles (dinero, identidad, cifrado, autorización, Citas, IA) | SEC-02 |
| Análisis estático, dependencias y secretos | Reglas de análisis en `security/`, ajustadas a LUMEN; cero secretos en el repositorio | SEC-02 |
| Análisis dinámico y fuzzing | DAST en preproducción y fuzzing continuo de APIs y del parser de mensajes | SEC-03 |
| Cadena de suministro | SBOM, verificación y firma de dependencias y artefactos; revisión de cada SDK de terceros antes de entrar | SEC-04, 37 |
| Seguridad móvil | MASVS L2, atestación de app y dispositivo, ofuscación y detección de manipulación | SEC-05 a 07 |
| Autenticación y sesiones | Passkeys, biometría, detección de duplicado de SIM, tokens de vida corta, bloqueo de emergencia | SEC-09, 10, NUC-03, 04, 25 |
| Acceso del personal | Mínimo privilegio, acceso temporal aprobado, llave física, registro de cada acceso; protección del soporte frente a ingeniería social | SEC-21, 36, TRV-22 |
| Criptografía y claves | `packages/crypto`, cifrado en reposo y de campo, HSM, rotación, protocolo de doble trinquete, tokenización de tarjetas | SEC-15 a 17, 19, NFR-05 |
| Infraestructura y nube | Redes aisladas, mTLS, TLS 1.3, configuración segura de la nube, contenedores firmados, entornos separados sin datos reales fuera de producción, identidad propia por servicio | SEC-08, 20, 28, 38, 39, NFR-10 |
| APIs y perímetro | Autorización por objeto, límites de peticiones, cortafuegos web, DDoS, bots, anti-scraping | SEC-11 a 13, 30 |
| Antifraude y abuso | Reglas y modelos de fraude, robo de cuentas, ofertas y perfiles falsos, estafas en chats | SEC-14, TRA-36, CIT-21 |
| Analista de detección (SOC) | SIEM, reglas de detección, vigilancia 24/7 | SEC-22 |
| Respuesta a incidentes (SOC) | Plan ensayado, contención, notificación en 72 horas, informe posterior; simulacro trimestral | SEC-23, 40 |
| Inteligencia de amenazas (SOC) | Seguimiento de vulnerabilidades y campañas que afecten al stack o al sector | SEC-27 |
| Pentesters (Red Team) | Pentest antes de cada lanzamiento y cambio mayor; red team anual; nunca prueban en producción sin autorización escrita del CISO | SEC-25 |
| Gestor de vulnerabilidades y bug bounty | Triaje, plazos de corrección y programa público de recompensas | SEC-26, 27 |
| Privacidad | Minimización de metadatos, limpieza de archivos subidos, retención y borrado, revisión de cruces entre modos | SEC-18, 31, 32, NUC-17, 23, 24 |
| Seguridad de la IA | Defensa ante inyección de instrucciones, confirmación obligatoria de acciones, pruebas adversarias de los asistentes | SEC-29, CUM-07 |
| GRC | Evaluación de proveedores, certificaciones, formación, mapa normativo con el DPO | SEC-33 a 35, CUM-01 a 13 |

**Reglas propias de la División:**
1. Toda vulnerabilidad se clasifica (crítica, alta, media, baja) y se corrige en los plazos de SEC-27. Una crítica abierta bloquea todas las entregas del módulo afectado.
2. Los hallazgos del Red Team van directamente al CISO, nunca solo al equipo afectado.
3. Ningún agente fuera de la División puede desactivar una regla de análisis, una alerta del SOC o una puerta de entrega.
4. Ante un incidente, el agente de respuesta puede activar interruptores (TRV-18) y el bloqueo de emergencia de cuentas sin esperar aprobación; informa al CISO en el momento.
5. Las pruebas ofensivas se hacen en entornos aislados con datos sintéticos.

---

## 8. Equipos de producto

### Equipo Núcleo (NUC, MSG, TRV)
Carpetas: `core/identity/`, `core/graph/`, `core/messaging/`, `core/services/`, `apps/admin/`. La Cartera (`core/wallet/`) es del Equipo Banco.

```
Lead del Núcleo
├── Agente de Identidad y KYC
├── Agente de Privacidad y modos
├── Agente de Grafo y reputación
├── Agente de Suscripciones
├── Agente de Mensajería (réplica de WhatsApp)
│   ├── Agente de Chat, grupos y cifrado
│   ├── Agente de Llamadas de voz y vídeo
│   └── Agente de Estados, canales y comunidades
├── Agente de Experiencia transversal
├── Agente de Notificaciones y búsqueda
├── Agente de Moderación y herramientas internas
├── Campeón de seguridad
└── QA del Núcleo
```

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Identidad y KYC | Registro, usuario, passkeys, dos pasos, KYC, edad, verificación facial, sesiones, multidispositivo, cuentas de empresa, recuperación, acceso con cuentas de terceros | NUC-01 a 08, 11 a 14, 18, 22, 25, 26 |
| Privacidad y modos | Modos, permisos de cruce, centro de privacidad, términos y consentimientos | NUC-09, 10, 17, 23, 24, NFR-09 |
| Grafo y reputación | Contactos, bloqueo global, reseñas y reputación | NUC-19, 20 |
| Suscripciones | LUMEN Plus: planes, ventajas por pilar, alta y baja; el cobro lo hace la Cartera o la tienda de apps | NUC-21 |
| Chat, grupos y cifrado | Chat cifrado, grupos, voz, ver una vez, temporales, bloqueo, archivos, encuestas, eventos, solicitudes, presencia, ubicación, empresas, denuncias, reenvíos | MSG-01 a 16, 26 a 41 |
| Llamadas de voz y vídeo | Llamadas, pestaña, pantalla compartida, chats de voz | MSG-17 a 22 |
| Estados, canales y comunidades | Estados, canales y comunidades | MSG-23 a 25 |
| Experiencia transversal | Onboarding, ajustes, recorridos cruzados, soporte, ayuda, invitaciones, páginas legales, opinión, uso sin conexión | NUC-15, 16, TRV-06, 08, 13, 15, 16, 19, 21 |
| Notificaciones y búsqueda | Bandeja por modos, notificaciones, búsqueda global | TRV-03 a 05 |
| Moderación y herramientas internas | Denuncias, moderación, panel interno y colas de revisión | TRV-07, 11, 22, CUM-02 |

**Reglas propias:** el Núcleo no conoce la lógica de ningún pilar. La Mensajería usa solo `packages/crypto`; ningún servicio del Núcleo puede leer el contenido de los mensajes.

### Equipo Banco (BAN + Cartera)
Carpetas: `pillars/banco/`, `core/wallet/`. Es el equipo con reglas más estrictas.

```
Lead de Banco
├── Arquitecto de Ledger
│   ├── Agente de Ledger y conciliación
│   └── Agente de Auditoría financiera
├── Agente de Integración BaaS
│   ├── Agente de Cuentas e IBAN
│   ├── Agente de Tarjetas
│   └── Agente de Inversión, cripto y crédito (V2, sujeto a licencia)
├── Agente de Pagos
│   ├── Agente de Pagos entre usuarios y división de gastos
│   └── Agente de Transferencias y recibos
├── Agente de Ahorro y finanzas personales
├── Agente de Planes, puntos y ventajas
├── Agente de Fraude (enlace con la célula Antifraude)
├── Agente de Cumplimiento financiero (KYC/AML, PSD2)
├── Desarrollador móvil de Banco
├── Campeón de seguridad
└── QA financiero
```

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Arquitecto de Ledger | Libro contable de doble entrada y su integridad | BAN-02, NFR-07, 08 |
| Ledger y conciliación | Asientos, saldos, multidivisa, conciliación diaria, notificación de cada movimiento | BAN-02, 17, 34, 35 |
| Auditoría financiera | Registro inmutable, extractos, certificados, información fiscal | BAN-35, 43, NFR-07 |
| Integración BaaS | Única pieza que habla con la entidad socia | BAN-01, 03, 04, 10, 16 |
| Cuentas e IBAN | Apertura, cuenta conjunta, banca web, comisiones y garantías | BAN-01, 23, 36, 45 |
| Tarjetas | Tarjetas virtual, física y desechable, controles, bloqueo de comercios y categorías, cajeros, disputas | BAN-03 a 07, 33, 42, 44 |
| Inversión, cripto y crédito | Solo con licencia de la entidad socia | BAN-27 a 29, CUM-04 |
| Pagos entre usuarios y división | Envío y petición, botes, dividir, QR y enlaces, botón de pago, API de cobro | BAN-09, 12, 14, 37, 38, 41, MSG-29, SOC-22, CIT-27, COM-14 |
| Transferencias y recibos | SEPA, recargas, nómina, recibos y pagos programados | BAN-10, 11, 18, 19, 39, 40 |
| Ahorro y finanzas personales | Huchas, redondeo, suscripciones, analítica, cashback, asistente | BAN-08, 13, 15, 20, 21, 30 |
| Planes, puntos y ventajas | Planes, programa de puntos, seguros, eSIM | BAN-22, 24 a 26 |
| Fraude | Identificación de llamadas y reglas de fraude de pagos, con la célula Antifraude | BAN-31, 32, SEC-14 |
| Cumplimiento financiero | Antiblanqueo, autenticación reforzada, informes a la entidad socia | NFR-06, CUM-03, 05 |

**Reglas propias:**
1. Importes como enteros en céntimos, nunca en coma flotante.
2. Toda operación de dinero es idempotente (clave única por operación).
3. El ledger es de doble entrada y no se edita ni se borra: se corrige con asientos nuevos.
4. Autenticación reforzada en toda operación que la normativa exija.
5. Cobertura mínima del 80 % (NFR-15) y revisión obligatoria de AppSec en cada PR.
6. Desarrollo y pruebas solo contra el sandbox de la entidad socia.
7. Los demás pilares solo usan la API pública de Cartera (`cobrar`, `pagar`, `reembolsar`, `dividir`, `consultar saldo`).

### Equipo Social (SOC)
Carpetas: `pillars/social/`.

```
Lead de Social
├── Agente de Perfil y relaciones
├── Agente de Contenido y multimedia
│   └── Agente de Historias
├── Agente de Feed y recomendación
├── Agente de Creadores y directos
├── Agente de Integraciones sociales
├── Agente de Seguridad del contenido
├── Desarrollador móvil de Social
├── Campeón de seguridad
└── QA de Social
```

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Perfil y relaciones | Perfil, seguir, privacidad, mejores amigos, mapa de amigos, seguidores inactivos, ocultar me gusta | SOC-01 a 03, 15, 27, 34 |
| Contenido y multimedia | Publicaciones, Reels, editor, cámara, hashtags, borradores, archivo, colaboraciones, vídeo largo | SOC-04 a 07, 16, 17, 19, 30 a 33 |
| Historias | Historias, destacadas y notas | SOC-08 a 10 |
| Feed y recomendación | Feed, Explorar, pestaña Amigos, reposts, bienestar digital | SOC-11 a 14, 35 |
| Creadores y directos | Directos, canales de difusión, estadísticas, monetización | SOC-18, 20, 26, 28 |
| Integraciones sociales | Etiquetas LUMEN, eventos y bote, reseñas, patrocinado | SOC-21 a 23, 29 |
| Seguridad del contenido | Palabras ocultas, restringir, denuncias, etiqueta de IA, contenido sensible | SOC-24, 25, 36 |

**Reglas propias:** la mensajería es la del Núcleo. Las fotos se suben sin metadatos de ubicación (SEC-31). El mapa de amigos está apagado por defecto.

### Equipo Trabajo (TRA)
Carpetas: `pillars/trabajo/`.

```
Lead de Trabajo
├── Agente de Perfil profesional y CV
├── Agente de Ofertas y búsqueda
├── Agente de Matching y recomendación
├── Agente de Selección
├── Agente de Turnos y fichaje
├── Agente de Contratos y pagos
├── Agente de Cumplimiento laboral
├── Desarrollador móvil de Trabajo
├── Desarrollador web de empleadores
├── Campeón de seguridad
└── QA de Trabajo
```

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Perfil profesional y CV | Perfil, CV, cartas, importar CV, habilidades, página de empresa, opiniones, publicaciones, eventos | TRA-01 a 04, 21, 22, 30, 31, 35 |
| Ofertas y búsqueda | Publicación con salario obligatorio, búsqueda, colecciones, inscritos, alertas, ofertas fraudulentas | TRA-05, 06, 09, 11, 13, 16, 17, 29, 33, 36 |
| Matching y recomendación | Recomendadas, encaje, segmentación con IA, contactos | TRA-07, 08, 18, 23 |
| Selección | Candidatura, estados, chat, preguntas, asistente, reclutadores verificados, entrevistas | TRA-10, 12, 14, 15, 19, 20, 34 |
| Turnos y fichaje | Turnos por horas y fichaje | TRA-24, 25 |
| Contratos y pagos | Contrato digital, pagos vía Cartera, valoraciones, facturación freelance, premium | TRA-26 a 28, 32, 37 |
| Cumplimiento laboral | Normativa laboral, de intermediación y transparencia retributiva | CUM-08, 11 |

**Reglas propias:** el perfil profesional nunca muestra datos del modo Citas. Una oferta sin salario no se publica.

### Equipo Citas (CIT)
Carpetas: `pillars/citas/`. El equipo con más carga de seguridad personal y datos sensibles.

```
Lead de Citas
├── Agente de Perfil de citas y preferencias
├── Agente de Descubrimiento y matching
├── Agente de Chat de citas
├── Agente de Planificador de citas
├── Agente de Seguridad personal
│   └── Agente de Detección de abuso
├── Agente de Premium y modos sociales
├── Desarrollador móvil de Citas
├── Campeón de seguridad
└── QA de Citas
```

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Perfil de citas y preferencias | Perfil, intenciones, guía con IA, pausa e incógnito, ocultarse de contactos, capítulos, integraciones | CIT-01, 02, 04, 28, 31, 32, 36 |
| Descubrimiento y matching | Descubrimiento, likes, selección diaria, emparejamiento con IA, modos, explorar, preferencias | CIT-05 a 09, 13 a 16, 34 |
| Chat de citas | Match, chat, primer mensaje, ideas, videollamada, deshacer match | CIT-10 a 12, 19, 38 |
| Planificador de citas | Eventos, plan con restaurante, reserva desde el chat, cuenta dividida | CIT-17, 25 a 27 |
| Seguridad personal | Verificación, compartir la cita, botón de seguridad, valoración tras la cita | CIT-03, 23, 33 |
| Detección de abuso | Mensajes ofensivos, imágenes explícitas, denuncias, perfiles falsos | CIT-21, 22, 24 |
| Premium y modos sociales | Planes, impulso, deshacer, cambiar de ciudad, modo amistad, citas rápidas | CIT-18, 20, 29, 30, 35, 37 |

**Reglas propias:** sin KYC no hay Citas. Orientación sexual, preferencias y fotos son datos sensibles: cifrados a nivel de campo (SEC-15), nunca usados fuera de Citas ni visibles en otros modos. La ubicación se muestra solo como distancia aproximada.

### Equipo Comida (COM)
Carpetas: `pillars/comida/`.

```
Lead de Comida
├── Agente de Catálogo y búsqueda
├── Agente de Pedidos y carrito
│   └── Agente de Pedidos de grupo
├── Agente de Reservas
├── Agente de Logística y seguimiento
├── Agente de Pagos y liquidaciones
├── Agente de Valoraciones y fidelidad
├── Agente de Seguridad alimentaria
├── Desarrollador móvil de Comida
├── Desarrollador web de restaurantes
├── Campeón de seguridad
└── QA de Comida
```

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Catálogo y búsqueda | Inicio, restaurantes, supermercado, filtros, mapa, vídeos, expertos | COM-01 a 05, 22 |
| Pedidos y carrito | Domicilio, recogida, cestas, programados, repetir, regalos, direcciones, pedido para otra persona | COM-09 a 11, 13, 16, 27, 33, 37 |
| Pedidos de grupo | Pedido compartido con pago individual | COM-14 |
| Reservas | Reserva, descuentos, gestión, notas, política de cancelación | COM-18, 19, 31, 32, 38 |
| Logística y seguimiento | Seguimiento con hora estimada y mapa, socios de reparto, reparto propio | COM-12, 30, 34 |
| Pagos y liquidaciones | Cobros, suscripción, propinas, reembolsos, tickets y facturas, liquidaciones | COM-17, 24 a 26, 29, 36 |
| Valoraciones y fidelidad | Reseñas, listas, amigos, ofertas flash, puntos, tarjeta regalo, valorar al repartidor | COM-06 a 08, 15, 20, 21, 35 |
| Seguridad alimentaria | Alérgenos obligatorios | COM-23, CUM-10 |
| Desarrollador web de restaurantes | Panel de restaurante dentro de `apps/business/` | COM-28 |

**Reglas propias:** ningún plato se publica sin alérgenos. La ubicación del repartidor solo se comparte durante la entrega.

### Equipo Tienda (TIE)
Carpetas: `pillars/tienda/`.

```
Lead de Tienda
├── Agente de Catálogo y búsqueda
├── Agente de Carrito y pedidos
├── Agente de Devoluciones y opiniones
├── Agente de Vendedores
├── Desarrollador móvil de Tienda
├── Campeón de seguridad
└── QA de Tienda
```

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Catálogo y búsqueda | Portada, categorías, ficha, guardados | TIE-01, 02 |
| Carrito y pedidos | Carrito de varias tiendas, un solo pago con Cartera, seguimiento, avisos | TIE-03, 04, 06 |
| Devoluciones y opiniones | Reclamaciones con fotos, devoluciones, desacuerdos con soporte, opiniones | TIE-04, 05 |
| Vendedores | Alta con identidad verificada y datos legales, productos, ventas, cobros y comisiones | TIE-07 a 10 |

**Reglas propias:** quien compra ve quién vende (nombre o razón social, NIF y contacto) antes de pagar. El dinero espera en la Cartera hasta que acaba el plazo de devolución. Solo opina quien ha recibido el producto, y su nombre no sale. Nadie paga por salir antes; los anuncios van marcados. El aviso de un producto retirado por seguridad llega siempre.

### Equipo Empresas (EMP)
Carpetas: `apps/business/` (estructura común), `pillars/empresas/`. Los paneles de restaurante (COM-28) y de empleadores (TRA-16 a 19) los construyen Comida y Trabajo dentro de esta estructura.

```
Lead de Empresas
├── Agente de Cuentas, roles y acceso
├── Agente de Analítica de negocio
├── Agente de Facturación
├── Agente de Reseñas y promociones
├── Agente de Integraciones y API
├── Desarrollador web de empresas
├── Campeón de seguridad
└── QA de Empresas
```

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |
| Cuentas, roles y acceso | Roles, varios locales, acceso con passkey o llave, registro de actividad | EMP-01, 02, 08, 09 |
| Analítica de negocio | Ventas, reservas, candidaturas y valoraciones | EMP-03 |
| Facturación | Facturas de LUMEN a empresas | EMP-04 |
| Reseñas y promociones | Responder reseñas, promociones y anuncios | EMP-05, 06 |
| Integraciones y API | Claves de API restringidas y caducables, con revisión de la célula de APIs | EMP-07 |

---

## 9. Protocolo entre equipos

1. **Petición:** el Lead que necesita algo de otro equipo abre una petición con el ID de requisito, el contrato afectado y el motivo.
2. **Modelo de amenazas:** si la petición toca datos sensibles, el Arquitecto de seguridad actualiza el modelo antes de seguir.
3. **Contrato:** el equipo dueño propone el cambio en `packages/contracts/`; lo aprueban el Arquitecto jefe y, si aplica, la División de Seguridad.
4. **Implementación:** el equipo dueño implementa en su carpeta y supera las puertas de la sección 2.
5. **Recorrido:** el QA de recorridos cruzados añade o actualiza la prueba en `e2e/journeys/`.

| Necesita | De | Para |
| --- | --- | --- |
| Social, Citas, Trabajo, Comida, Empresas | Banco (Cartera) | Cobros, pagos, botes, reembolsos, nóminas, liquidaciones |
| Todos | Núcleo | Identidad, modos, mensajería, notificaciones, búsqueda, moderación |
| Todos | App y Diseño | Componentes y tokens del Sistema de diseño |
| Todos | División de Seguridad | Modelos de amenazas, revisiones, `packages/crypto` |
| Citas | Comida | Reservas y pedidos desde el chat |
| Social y Comida | Entre sí | Reseñas en el feed y recomendados por amigos |
| Trabajo | Comida | Ofertas de restaurantes asociados |

---

## 10. Registro de equipos

| Prefijo | Equipo | Carpetas | Lead |
| --- | --- | --- | --- |
| NUC, MSG, TRV | Núcleo | `core/identity/`, `core/graph/`, `core/messaging/`, `core/services/`, `apps/admin/` | Lead del Núcleo |
| BAN | Banco | `pillars/banco/`, `core/wallet/` | Lead de Banco |
| SOC | Social | `pillars/social/` | Lead de Social |
| TRA | Trabajo | `pillars/trabajo/` | Lead de Trabajo |
| CIT | Citas | `pillars/citas/` | Lead de Citas |
| COM | Comida | `pillars/comida/` | Lead de Comida |
| EMP | Empresas | `apps/business/`, `pillars/empresas/` | Lead de Empresas |
| SEC | División de Seguridad | `security/`, `packages/crypto/` | CISO |
| CUM | Cumplimiento | — | Responsable de cumplimiento y DPO |
| NFR | Plataforma, Calidad, App y Diseño | `infra/`, `packages/ui/`, `packages/i18n/` | Leads de plataforma |
| — | Datos e IA | `data/` | Lead de Datos e IA |

---

## 11. Plantilla para añadir un pilar nuevo

Cuando LUMEN incorpore una funcionalidad grande nueva (por ejemplo, Transporte o Vivienda), se convierte en pilar:

1. **Prefijo:** tres letras libres (por ejemplo, `TRP`).
2. **Requisitos:** identificar la app líder del nicho, analizar sus funcionalidades y añadir su sección en la Ficha de requisitos con IDs, referencia y fases. Al menos una función en fase Lanzamiento y un recorrido cruzado con otro pilar.
3. **Seguridad y cumplimiento:** el Arquitecto de seguridad hace el modelo de amenazas del pilar y el DPO revisa la normativa aplicable; sus requisitos se añaden a SEC y CUM.
4. **Diseño:** el Director de diseño asigna el icono del pilar en el Sistema de diseño (no hay colores de pilar).
5. **Carpetas y contratos:** `pillars/<nombre>/`, `apps/mobile/src/pillars/<nombre>/` y sus contratos en `packages/contracts/`.
6. **Equipo:** copiar este bloque y rellenarlo:

```
### Equipo <Nombre> (<PREFIJO>)
Carpetas: pillars/<nombre>/

Lead de <Nombre>
├── Agente de <dominio principal 1>
├── Agente de <dominio principal 2>
├── Agente de Integraciones (Cartera, Núcleo, otros pilares)
├── Agente de Cumplimiento de <Nombre>   # si el dominio está regulado
├── Desarrollador móvil de <Nombre>
├── Campeón de seguridad
└── QA de <Nombre>

| Agente | Responsabilidad | Requisitos |
| --- | --- | --- |

Reglas propias: <datos sensibles, regulación, límites con otros pilares>
```

7. **Registro:** añadir la fila en la sección 10.
8. **Aprobación:** Orquestador, Arquitecto jefe, CISO y DPO validan el alta antes de empezar a desarrollar.

---

## 12. Ramas, entornos y distribución

Se construye la app completa, pero la **primera versión pública solo incluye Social y Tienda** (con el Núcleo, la Mensajería, la Seguridad y el Cumplimiento que necesitan). Banco, Trabajo, Citas, Comida y Empresas se desarrollan igual, pero no llegan al público hasta que se decida y estén autorizados.

| Rama | Qué contiene | Para qué | Quién fusiona |
| --- | --- | --- | --- |
| `main` | La versión pública: Social y Tienda | Definitiva. Todo comprobado y listo para distribuir | CTO Orquestador, con aprobación del CISO y del QA de recorridos |
| `test` | Copia de `main` | Probar funcionalidades antes de pasarlas a `main` | Lead de Calidad |
| `alpha` | La app completa, con los seis pilares | Desarrollo de todo el producto | Arquitecto jefe |
| `beta` | Copia de `alpha` | Probar funcionalidades nuevas antes de pasarlas a `alpha` | Lead del equipo dueño |

**Flujo de trabajo:**
1. Toda funcionalidad nueva nace en una rama `feat/<PREFIJO>-<id>-<nombre>` creada desde `beta`.
2. `feat/*` → `beta` con PR y las puertas de PR y de revisión de seguridad de la sección 2.
3. `beta` → `alpha` cuando la funcionalidad supera sus pruebas y la puerta de preproducción.
4. Lo que va a la versión pública pasa de `alpha` → `test` (solo los módulos permitidos en `main`) y de `test` → `main` tras la puerta de lanzamiento.
5. Correcciones urgentes de producción: rama `hotfix/*` desde `main`, se fusiona en `main` y se lleva después a `test`, `alpha` y `beta`.

**Reglas:**
1. Nadie hace commit directo en `main`, `test` ni `alpha`. Las cuatro ramas están protegidas y exigen PR, revisiones y CI en verde.
2. Qué pilares ve el usuario se decide con **feature flags** (TRV-18), no borrando código. En `main` y `test` los flags de Banco, Trabajo, Citas, Comida y Empresas están apagados y no se pueden encender desde el cliente: el servidor rechaza sus rutas.
3. El binario público no incluye el código de los pilares apagados (se excluyen en la compilación), para reducir tamaño (NFR-17) y superficie de ataque.
4. En la versión pública, el Núcleo va sin Cartera y la Mensajería sin pagos en el chat. Las compras de la Tienda se pagan con tarjeta a través de un proveedor autorizado (D-297), y LUMEN Plus no se vende (D-282).
5. Cada rama despliega en su propio entorno aislado (SEC-38): `main` → producción, `test` → preproducción, `alpha` y `beta` → entornos de desarrollo con datos sintéticos.
6. Nada pasa a `test` ni a `main` hasta que Pau haya probado la app en su móvil y lo diga.
7. Activar un pilar nuevo en `main` exige: requisitos de fase Lanzamiento completos, pentest (SEC-25), revisión del DPO, y en Banco la autorización o el acuerdo con la entidad socia.
