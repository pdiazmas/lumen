/**
 * Las únicas etiquetas que pueden elegir un anuncio: comida y compras, en castellano, catalán e
 * inglés. Es una lista cerrada a propósito: una abierta con excepciones dejaría pasar temas de
 * salud, religión, política u orientación sexual.
 */
const COMMERCIAL_TAGS = new Set(
  `
  comida menjar food foodie receta recepta recipe recetas receptes cocina cuina cooking restaurante
  restaurant tapas brunch desayuno esmorzar breakfast cena sopar dinner almuerzo dinar lunch postre
  postres dessert pan pa bread panaderia fleca bakery pasteleria pastisseria pastry tarta pastis cake
  galletas galetes cookies chocolate xocolata cafe coffee te tea pizza pasta sushi ramen burger
  hamburguesa hamburguesas paella arroz arros marisco peix pescado queso formatge cheese vino vi wine
  cerveza cervesa beer helado gelat icecream ensalada amanida salad italiana japonesa mexicana
  moda fashion ropa roba clothes outfit look estilo estil style zapatos sabates shoes zapatillas
  sneakers bolso bossa bag vestido vestit dress camiseta samarreta tshirt joyas joies jewelry jewellery
  pendientes arracades collar anillo reloj rellotge watch gafas ulleres vintage
  belleza bellesa beauty maquillaje maquillatge makeup perfume cosmetica skincare peluqueria pelo cabell
  hogar llar home casa deco decoracion decoracio decor interiorismo interiorisme interiordesign muebles
  mobles furniture lampara lampada cocinar jardin jardi garden plantas plantes plants flores flors
  flowers diy bricolaje bricolatge
  ceramica pottery artesania craft crafts handmade hechoamano fetama madera fusta wood ganchillo
  crochet costura sewing punto knitting ilustracion illustracio illustration arte art fotografia
  photography
  tecnologia technology tech gadgets movil mobil ordenador ordinador auriculares auriculars gaming
  videojuegos videojocs videogames consola lego juegosdemesa jocsdetaula boardgames juguetes joguines
  toys libros llibres books lectura musica music vinilo vinils vinyl
  deporte esport sport sports running ciclismo ciclisme cycling bici bike futbol football baloncesto
  basquet basketball tenis tennis padel escalada climbing senderismo senderisme hiking montana muntanya
  camping surf esqui natacion natacio swimming
  mascotas mascotes pets perro perros gos gossos dog dogs gato gatos gat gats cat cats
  viajes viatges travel regalo regal regalos regals gift gifts compras compres
  shopping
  `
    .trim()
    .split(/\s+/),
);

/** Etiqueta sin tildes ni mayúsculas, como se escriba. */
export const isCommercialTag = (tag: string) =>
  COMMERCIAL_TAGS.has(tag.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase());
