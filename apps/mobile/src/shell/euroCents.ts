/** «19.500» o «11,50» → céntimos enteros; `null` si no es un importe. */
export function euroCents(text: string): number | null {
  const clean = text.trim().replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** Céntimos → lo que se escribiría en el campo: «1200» → «12», «1250» → «12,50». */
export function euroText(cents: number): string {
  const euros = Math.trunc(cents / 100);
  const rest = cents % 100;
  return rest ? `${euros},${String(rest).padStart(2, '0')}` : String(euros);
}
