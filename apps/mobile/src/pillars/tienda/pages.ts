import { sellerApi, tiendaApi } from './api';

/** Los pedidos llegan por número de página; las listas de la app siguen por un cursor. */
const byPage =
  <T extends { id: string }>(
    load: (page: number) => Promise<{ orders: T[]; nextPage: number | null }>,
  ) =>
  async (after?: string): Promise<{ items: T[]; next?: string }> => {
    const { orders, nextPage } = await load(Number(after ?? 0));
    return { items: orders, next: nextPage === null ? undefined : String(nextPage) };
  };

export const ordersPage = byPage(tiendaApi.orders);
export const salesPage = byPage((page) => sellerApi.sales(page));
export const waitingSalesPage = byPage((page) => sellerApi.sales(page, '1'));
