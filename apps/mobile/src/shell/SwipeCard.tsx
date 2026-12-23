import { useTheme } from '@lumen/ui';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Animated, PanResponder, useWindowDimensions } from 'react-native';

/** Cuánto hay que arrastrar de lado para que cuente; menos, la tarjeta vuelve a su sitio. */
const SWIPE_AT = 110;
const SWIPE_VELOCITY = 0.8;
const OUT_MS = 180;
const TILT = '6deg';

/**
 * Tarjeta que se desliza de lado para decidir (Citas): a la derecha sí, a la izquierda no. Solo se
 * lleva el gesto si es claramente horizontal, para no pelear con el desplazamiento de la pantalla.
 * Los botones siguen ahí: el gesto es un atajo, no la única forma.
 */
export function SwipeCard({
  children,
  resetKey,
  onLeft,
  onRight,
}: {
  children: ReactNode;
  /** Al cambiar (otra tarjeta), vuelve al centro. */
  resetKey: string;
  onLeft: () => void;
  onRight: () => void;
}) {
  const { reduceMotion } = useTheme();
  const { width } = useWindowDimensions();
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => x.setValue(0), [resetKey, x]);
  const pan = useMemo(() => {
    const decide = (direction: 1 | -1) => {
      const done = direction > 0 ? onRight : onLeft;
      if (reduceMotion) return done();
      Animated.timing(x, {
        toValue: direction * width,
        duration: OUT_MS,
        useNativeDriver: true,
      }).start(done);
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_event, { dx, dy }) =>
        Math.abs(dx) > 16 && Math.abs(dx) > 2 * Math.abs(dy),
      onPanResponderMove: (_event, { dx }) => x.setValue(dx),
      onPanResponderRelease: (_event, { dx, vx }) => {
        if (dx > SWIPE_AT || vx > SWIPE_VELOCITY) return decide(1);
        if (dx < -SWIPE_AT || vx < -SWIPE_VELOCITY) return decide(-1);
        Animated.spring(x, { toValue: 0, useNativeDriver: true }).start();
      },
      onPanResponderTerminate: () =>
        Animated.spring(x, { toValue: 0, useNativeDriver: true }).start(),
    });
  }, [x, width, reduceMotion, onLeft, onRight]);
  const rotate = x.interpolate({
    inputRange: [-width, 0, width],
    outputRange: [`-${TILT}`, '0deg', TILT],
  });
  return (
    <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }, { rotate }] }}>
      {children}
    </Animated.View>
  );
}
