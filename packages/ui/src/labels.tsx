import { createContext, useContext, type ReactNode } from 'react';

/** Textos que dicen los propios componentes al lector de pantalla; la app los pasa en su idioma. */
export interface UiLabels {
  /** Lo que se añade al nombre de una cuenta verificada: «Laia, verificado». */
  verified: string;
  /** Estado de una casilla: iOS lo diría en inglés («checked») si no se le da el texto. */
  checked: string;
  unchecked: string;
  /** El tirador de una hoja: con lector de pantalla no se puede arrastrar ni tocar fuera. */
  close: string;
}

const LabelsContext = createContext<UiLabels>({
  verified: 'verificado',
  checked: 'marcada',
  unchecked: 'sin marcar',
  close: 'Cerrar',
});

export function UiLabelsProvider({ labels, children }: { labels: UiLabels; children: ReactNode }) {
  return <LabelsContext.Provider value={labels}>{children}</LabelsContext.Provider>;
}

export const useUiLabels = () => useContext(LabelsContext);
