import { createContext, useContext, type ReactNode } from 'react';

/** Textos que dicen los propios componentes al lector de pantalla; la app los pasa en su idioma. */
export interface UiLabels {
  /** Lo que se añade al nombre de una cuenta verificada: «Laia, verificado». */
  verified: string;
}

const LabelsContext = createContext<UiLabels>({ verified: 'verificado' });

export function UiLabelsProvider({ labels, children }: { labels: UiLabels; children: ReactNode }) {
  return <LabelsContext.Provider value={labels}>{children}</LabelsContext.Provider>;
}

export const useUiLabels = () => useContext(LabelsContext);
