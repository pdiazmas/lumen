import type { Cuisine, JobCategory } from '@lumen/contracts';

/**
 * Fotos de ambiente que viajan dentro de la app (D-145). Son imágenes generadas, sin personas
 * reconocibles ni marcas: ilustran un tipo de cocina, un sector o un apartado, nunca un local o una
 * empresa concretos. Cuando los locales suban sus propias fotos, estas quedan de reserva.
 */
export const pillarPhotos = {
  social: require('../../assets/photos/pilar-social.jpg'),
  banco: require('../../assets/photos/pilar-banco.jpg'),
  trabajo: require('../../assets/photos/pilar-trabajo.jpg'),
  citas: require('../../assets/photos/pilar-citas.jpg'),
  comida: require('../../assets/photos/pilar-comida.jpg'),
} as const satisfies Record<string, number>;

const CUISINE_PHOTOS: Record<Cuisine, number> = {
  catalana: require('../../assets/photos/rest-arroz.jpg'),
  japonesa: require('../../assets/photos/rest-sushi.jpg'),
  brasa: require('../../assets/photos/rest-brasa.jpg'),
  vegana: require('../../assets/photos/rest-vegano.jpg'),
  italiana: require('../../assets/photos/rest-pizza.jpg'),
  mediterranea: require('../../assets/photos/rest-mercado.jpg'),
};

const JOB_PHOTOS: Partial<Record<JobCategory, number>> = {
  hosteleria: require('../../assets/photos/empleo-hosteleria.jpg'),
  comercio: require('../../assets/photos/empleo-comercio.jpg'),
  tecnologia: require('../../assets/photos/empleo-tecnologia.jpg'),
  logistica: require('../../assets/photos/empleo-logistica.jpg'),
};

/** La foto de un tipo de cocina; sin dato (un pedido antiguo), la mesa del apartado. */
export function cuisinePhoto(cuisine: Cuisine | undefined): number {
  return cuisine ? CUISINE_PHOTOS[cuisine] : pillarPhotos.comida;
}

/** La foto de un sector de empleo; los que no tienen la suya usan la del apartado. */
export function jobPhoto(category: JobCategory): number {
  return JOB_PHOTOS[category] ?? pillarPhotos.trabajo;
}
