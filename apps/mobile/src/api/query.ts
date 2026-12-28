/** «?a=1&b=dos» con los parámetros que tienen valor; cadena vacía si no hay ninguno. */
export function toQuery(params: Record<string, string | number | undefined>): string {
  const pairs = Object.entries(params).filter(([, value]) => value);
  if (!pairs.length) return '';
  return `?${pairs.map(([key, value]) => `${key}=${encodeURIComponent(value!)}`).join('&')}`;
}
