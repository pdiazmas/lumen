import data from './licenses.generated.json';

/** Una pieza de software libre que va dentro de la app (generado con `pnpm licenses`). */
export interface OpenSourceLicense {
  id: string;
  name: string;
  version: string;
  license: string;
  text: string;
}

export const LICENSES: OpenSourceLicense[] = data.packages.map((p) => ({
  id: `${p.name}@${p.version}`,
  name: p.name,
  version: p.version,
  license: p.license,
  text: p.text.map((id) => data.paragraphs[id]).join('\n\n'),
}));

export const findLicense = (id: string) => LICENSES.find((l) => l.id === id);
