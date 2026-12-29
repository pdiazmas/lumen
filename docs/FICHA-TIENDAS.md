# Ficha de LUMEN en las tiendas

Todo lo que hay que escribir en App Store Connect y Google Play Console para la edición pública, Social
y Tienda (D-296). Está preparado y sin enviar: antes hacen falta la empresa, el nombre definitivo, la
prueba de seguridad externa y las cuentas de `docs/LANZAMIENTO.md`.

Los límites y los cuestionarios son los de diciembre de 2026
([Apple](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information),
[Google](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en)). Si cambia lo que
hace la app, se cambia aquí en el mismo PR.

## Textos

`LUMEN` está pendiente: hay otra «Lumen» en la App Store y falta buscar la marca.

### Castellano

- **Nombre** (30): LUMEN: social y tienda
- **Subtítulo de Apple** (30): Comparte, chatea y compra
- **Descripción corta de Google** (80): Publica, chatea con cifrado y compra a tiendas verificadas, en una sola cuenta.
- **Texto promocional de Apple** (170): Tus fotos, reels e historias, tus chats cifrados y una tienda con vendedores verificados. Una sola cuenta y tú decides qué ve cada persona.
- **Palabras clave de Apple** (100 bytes): fotos,reels,historias,amigos,mensajes,llamadas,cifrado,comprar,vender,tiendas,artesanía

**Descripción** (4.000):

```text
LUMEN junta en una sola cuenta lo que compartes, con quién hablas y lo que compras.

SOCIAL
• Publica fotos, vídeos, reels e historias.
• Elige entre una cuenta pública o una privada, y a quién dejas ver cada cosa.
• Reinicia tus recomendaciones cuando quieras.

MENSAJES
• Chats y llamadas con cifrado de extremo a extremo: ni LUMEN puede leerlos.
• Notas de voz que se transcriben en tu propio móvil.

TIENDA
• Compra a tiendas con la identidad verificada y mira siempre quién vende.
• Paga con tarjeta en una página segura. LUMEN no ve los datos de tu tarjeta.
• Tienes 14 días para devolver, y el vendedor no cobra hasta que acaba ese plazo.
• Abre tu tienda y vende. La comisión se dice antes de empezar.

TUS DATOS
• No vendemos tus datos. Lo opcional está apagado hasta que tú lo activas.
• Descarga tus datos o borra la cuenta desde la app.
• Denuncia y bloquea desde cualquier perfil, publicación o producto. Decide siempre una persona, y puedes reclamar.

LUMEN es solo para mayores de 18 años. Disponible en castellano, catalán e inglés.
```

### Català

- **Nom** (30): LUMEN: social i botiga
- **Subtítol d'Apple** (30): Comparteix, xateja i compra
- **Descripció curta de Google** (80): Publica, xateja amb xifratge i compra a botigues verificades, en un sol compte.
- **Text promocional d'Apple** (170): Les teves fotos, reels i històries, xats xifrats i una botiga amb venedors verificats. Un sol compte i tu decideixes què veu cadascú.
- **Paraules clau d'Apple** (100 bytes): fotos,reels,històries,amics,missatges,trucades,xifrat,comprar,vendre,botigues,artesania

**Descripció** (4.000):

```text
LUMEN reuneix en un sol compte el que comparteixes, amb qui parles i el que compres.

SOCIAL
• Publica fotos, vídeos, reels i històries.
• Tria entre un compte públic o un de privat, i a qui deixes veure cada cosa.
• Reinicia les teves recomanacions quan vulguis.

MISSATGES
• Xats i trucades amb xifratge d'extrem a extrem: ni LUMEN els pot llegir.
• Notes de veu que es transcriuen al teu propi mòbil.

BOTIGA
• Compra a botigues amb la identitat verificada i mira sempre qui ven.
• Paga amb targeta en una pàgina segura. LUMEN no veu les dades de la teva targeta.
• Tens 14 dies per tornar, i el venedor no cobra fins que s'acaba aquest termini.
• Obre la teva botiga i ven. La comissió es diu abans de començar.

LES TEVES DADES
• No venem les teves dades. El que és opcional està apagat fins que tu ho actives.
• Descarrega les teves dades o esborra el compte des de l'app.
• Denuncia i bloqueja des de qualsevol perfil, publicació o producte. Decideix sempre una persona, i pots reclamar.

LUMEN és només per a majors de 18 anys. Disponible en castellà, català i anglès.
```

### English

- **Name** (30): LUMEN: social and shop
- **Apple subtitle** (30): Share, chat and shop
- **Google short description** (80): Post, chat with encryption and buy from verified shops, all in one account.
- **Apple promotional text** (170): Your photos, reels and stories, encrypted chats and a shop with verified sellers. One account, and you decide what each person sees.
- **Apple keywords** (100 bytes): photos,reels,stories,friends,messages,calls,encrypted,buy,sell,shops,handmade,marketplace

**Description** (4,000):

```text
LUMEN brings what you share, who you talk to and what you buy into one account.

SOCIAL
• Post photos, videos, reels and stories.
• Choose a public or private account, and who sees each thing.
• Reset your recommendations whenever you like.

MESSAGES
• End-to-end encrypted chats and calls: not even LUMEN can read them.
• Voice notes transcribed on your own phone.

SHOP
• Buy from shops with a verified identity and always see who is selling.
• Pay by card on a secure page. LUMEN never sees your card details.
• You have 14 days to return, and the seller isn't paid until that period ends.
• Open your own shop. You see the commission before you start.

YOUR DATA
• We don't sell your data. Anything optional stays off until you turn it on.
• Download your data or delete your account from the app.
• Report and block from any profile, post or product. A person always decides, and you can appeal.

LUMEN is for people aged 18 or over. Available in Spanish, Catalan and English.
```

## Datos generales

| Campo                         | Apple                             | Google                        |
| ----------------------------- | --------------------------------- | ----------------------------- |
| Categoría                     | Redes sociales; segunda, Compras  | Social                        |
| Precio                        | Gratis, sin compras en la app     | Gratis, sin compras en la app |
| Países al empezar             | España                            | España                        |
| Política de privacidad        | `/legal/privacidad`               | `/legal/privacidad`           |
| Ayuda                         | `/legal/aviso` y Ayuda            | Correo de contacto público    |
| Borrar la cuenta              | Dentro de la app                  | `/legal/borrar-cuenta`        |
| Normas de protección infantil | —                                 | `/legal/proteccion-menores`   |
| Anuncios                      | Sí: reels patrocinados de tiendas | Sí                            |

Las direcciones van con el dominio definitivo. La página de ayuda de Apple tiene que llevar datos de
contacto reales: faltan los del titular en `/legal`.

La venta es de productos físicos, así que se paga con tarjeta y no con las compras de Apple o Google
([3.1.3(e)](https://developer.apple.com/app-store/review/guidelines/)).

## Edad

La app pide confirmar 18 años al darse de alta. En las dos tiendas se elige **18+**, aunque el
cuestionario dé menos (con las respuestas de abajo, en Apple saldría 13+ por ser red social).

| Pregunta                                          | Respuesta                                                                          |
| ------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Contenido creado por usuarios                     | Sí, con denuncia, bloqueo y revisión de personas                                   |
| Red social (obligatoria desde septiembre de 2026) | Sí. No se desactiva por edad: nadie menor de 18 entra                              |
| Mensajes y chat                                   | Sí, con texto, voz y vídeo                                                         |
| Compartir la ubicación                            | No                                                                                 |
| Publicidad                                        | Sí                                                                                 |
| Navegación web sin límites                        | No                                                                                 |
| Control de edad                                   | Sí: declaración al entrar; documento para vender                                   |
| Violencia, sexo, drogas, juego, salud             | No los ofrece la app; los desnudos se revisan y se retiran si incumplen las normas |

## Privacidad

Nada se usa para seguir a la persona en otras apps o webs, así que Apple no pide permiso de seguimiento.
Nada se vende. Todo viaja cifrado y se puede borrar.

| Dato                                           | ¿Unido a la persona? | Para qué                                | ¿Obligatorio?          |
| ---------------------------------------------- | -------------------- | --------------------------------------- | ---------------------- |
| Correo o teléfono                              | Sí                   | Cuenta y seguridad                      | Uno de los dos         |
| Nombre y nombre de usuario                     | Sí                   | Cuenta                                  | Sí                     |
| Dirección de envío                             | Sí                   | Pedidos                                 | Solo al comprar        |
| Historial de compras                           | Sí                   | Pedidos y recomendaciones               | Solo al comprar        |
| Fotos, vídeos y audio publicados               | Sí                   | Lo que se publica, y moderación         | No                     |
| Otro contenido (textos, opiniones, denuncias)  | Sí                   | Lo que se publica, y moderación         | No                     |
| Mensajes a soporte                             | Sí                   | Atención                                | No                     |
| Interacción con publicaciones y anuncios       | Sí                   | Ordenar lo que se ve; anuncios; 90 días | Sí                     |
| Identificador de cuenta y del aparato (avisos) | Sí                   | Cuenta, seguridad y avisos              | Sí; avisos, no         |
| Analítica de uso y fallos                      | No                   | Mejorar la app                          | No, apagada al empezar |
| Resultado de verificar la identidad            | Sí                   | Poder vender                            | Solo al vender         |

- **Chats:** cifrados de extremo a extremo, LUMEN no puede leerlos. Google permite no declararlos por eso;
  los que alguien adjunta a una denuncia van en «Otro contenido».
- **Tarjeta y datos de cobro:** se escriben en la página de Stripe y LUMEN no los recibe.
- **Ubicación y agenda:** no se piden en esta edición (D-298).
- **Compartidos con terceros:** solo con quien presta el servicio por encargo (alojamiento, Brevo, Twilio,
  verificación de identidad, Stripe). Hay que repetirlo igual que en `/legal/privacidad`.

## Revisión

Poner en el servidor `REVIEW_EMAIL` y `REVIEW_CODE` (seis cifras al azar), dar de alta esa cuenta con ese
correo y dejarle un par de publicaciones, un chat y un pedido. Los dos valores se escriben en la ficha,
nunca en el repositorio, y se quitan del servidor cuando acaba la revisión.

Notas para quien revisa, en inglés:

```text
LUMEN is a social network with end-to-end encrypted chat and a marketplace for physical goods.

Sign in: tap "I already have an account", then "Use a code", and choose "Email". Enter the email from
the demo account field and use the password field value as the 6-digit code. No email is sent for this account.

- User-generated content: report from the "..." menu on any post, profile, comment, message or product;
  block from any profile. Reports are reviewed by people. Rules: /legal/normas
- Payments: only physical goods, paid by card on Stripe's page. No digital goods are sold.
- Sellers must verify their identity and their details are shown on each shop.
- Account deletion: Ajustes > Centro de privacidad > Borrar mi cuenta.
- Encryption: standard algorithms (Olm, XChaCha20-Poly1305) for private messages.
- Background fetch checks for new notifications. Background audio keeps calls running.
```

Antes de enviarla:

- [ ] Decidir quién contesta al revisor: nombre, correo y teléfono.
- [ ] Declarar el cifrado (`usesNonExemptEncryption`): Apple puede pedir un documento, y Francia el suyo.
- [ ] Declarar en Apple si quien publica es comerciante (DSA): dirección, teléfono y correo se ven en la ficha.
- [ ] En Google, subir primero a prueba interna y mirar su informe previo.

## Capturas

De la edición pública, en los tres idiomas, con cuentas y productos inventados y fotos propias.

- **Apple:** hasta 10 de iPhone, a 1320 × 2868, sin transparencia. No hace falta iPad.
- **Google:** de 2 a 8 a 1080 × 1920, un icono de 512 × 512 y una imagen de cabecera de 1024 × 500.

| Orden | Pantalla             | Texto                         |
| ----- | -------------------- | ----------------------------- |
| 1     | Inicio               | Lo tuyo, en una sola cuenta   |
| 2     | Reels                | Comparte lo que te mueve      |
| 3     | Chat                 | Chats que solo leéis vosotros |
| 4     | Portada de la Tienda | Compra a tiendas verificadas  |
| 5     | Ficha de un producto | 14 días para devolver         |
| 6     | Centro de privacidad | Tú decides sobre tus datos    |

Se hacen con la versión final: ahora saldrían con pantallas que aún pueden cambiar.
