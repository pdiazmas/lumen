import { tokenData } from '@lumen/ui/src/tokens.generated';

const kebab = (name: string) => name.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/**
 * Variables CSS de los tokens de diseño (misma fuente que la app): colores oscuros por defecto y
 * claros con `prefers-color-scheme`, tipografía, espacios y radios.
 */
export function themeCss(): string {
  const colorVars = (theme: 'dark' | 'light') =>
    Object.entries(tokenData.colors[theme])
      .map(([name, value]) => `--c-${kebab(name)}:${value};`)
      .join('');
  const scale = (prefix: string, values: Record<string, number>) =>
    Object.entries(values)
      .map(([name, value]) => `--${prefix}-${name}:${value}px;`)
      .join('');
  const type = Object.entries(tokenData.typography)
    .map(([name, t]) => {
      const spacing = 'letterSpacingEm' in t ? `letter-spacing:${t.letterSpacingEm}em;` : '';
      const family = t.family === 'mono' ? 'var(--font-geist-mono)' : 'var(--font-geist-sans)';
      return `.t-${kebab(name)}{font-family:${family};font-size:${t.fontSize}px;line-height:${t.lineHeight}px;font-weight:${t.fontWeight};${spacing}}`;
    })
    .join('');
  return [
    `:root{color-scheme:dark;${colorVars('dark')}${scale('s', tokenData.space)}${scale('r', tokenData.radius)}}`,
    `@media (prefers-color-scheme: light){:root{color-scheme:light;${colorVars('light')}}}`,
    type,
  ].join('\n');
}
