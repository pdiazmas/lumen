/** Quién vende, con un NIF inventado que pasa el control (NUC-06). */
export const SHOP_BUSINESS = {
  legalName: 'Laia Giró Vila',
  taxId: '12345678Z',
  email: 'hola@laia.example',
};
export const FOOD_BUSINESS = { ...SHOP_BUSINESS, healthRegistry: '26.001234/L' };
