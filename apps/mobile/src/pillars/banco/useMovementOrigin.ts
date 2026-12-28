import type { MovementOrigin, MovementPlace } from '@lumen/contracts';
import type { Href } from 'expo-router';
import { useCallback } from 'react';
import { useResource } from '@/api/useResource';
import { bancoApi } from './api';

/** Movimientos que vienen de un pedido o de una venta de otro pilar. */
const KINDS = ['compra', 'reembolso', 'liquidacion'];
const NONE: MovementOrigin = { chargeId: null, place: null };

/** Dónde se ve ese pedido o esas ventas. */
export function placeHref({ pillar, kind, id }: MovementPlace): Href {
  const params = { id: id ?? '' };
  if (pillar === 'tienda') {
    if (kind === 'ventas') {
      return id ? { pathname: '/tienda/ventas', params: { venta: id } } : '/tienda/vender';
    }
    return id ? { pathname: '/tienda/pedido/[id]', params } : '/tienda/pedidos';
  }
  if (kind === 'ventas') return { pathname: '/comida/liquidaciones/[id]', params };
  return { pathname: '/comida/pedido/[id]', params };
}

/** De qué pedido es un movimiento. Si no se sabe, su detalle se ve igual, sin el enlace. */
export function useMovementOrigin(id: string, kind: string | undefined): MovementOrigin {
  const asks = !!kind && KINDS.includes(kind);
  const { data } = useResource(
    useCallback(async () => (asks ? bancoApi.movementOrigin(id) : NONE), [id, asks]),
  );
  return data ?? NONE;
}
