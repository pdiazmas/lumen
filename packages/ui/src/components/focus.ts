import { useState } from 'react';
import { useTheme } from '../theme';

/** Anillo de foco de teclado: 2 px con 2 px de separación, color focus (solo se ve en web y con teclado). */
export function useFocusRing() {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return {
    focusProps: { onFocus: () => setFocused(true), onBlur: () => setFocused(false) },
    focusStyle: focused
      ? ({
          outlineColor: colors.focus,
          outlineWidth: 2,
          outlineStyle: 'solid',
          outlineOffset: 2,
        } as object)
      : null,
  };
}
