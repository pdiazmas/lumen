/** «19.500» o «11,50» → céntimos enteros; `null` si no es un importe. */
export function euroCents(text: string): number | null {
  const clean = text.trim().replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}
