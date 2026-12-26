import apiClient from './client';
import { CouponValidateResult, PublicOrderResult, PublicStoreData } from '../types';

export interface PublicOrderPayload {
  customerName: string;
  customerPhone: string;
  wilayaCode: string;
  address: string;
  productId: number;
  quantity: number;
  deliveryType: 'home' | 'desk';
  couponCode?: string;
}

// Public endpoints are specified with bare payloads; also accept the
// { success, data } envelope used by the authenticated modules.
const unwrap = <T,>(body: unknown): T => {
  if (body && typeof body === 'object' && 'data' in body) {
    return (body as { data: T }).data;
  }
  return body as T;
};

const storePath = (username: string) => `/public/store/${encodeURIComponent(username)}`;

export const storefrontApi = {
  getStore: async (username: string): Promise<PublicStoreData> => {
    const res = await apiClient.get(storePath(username));
    const data = unwrap<PublicStoreData>(res.data);
    return {
      store: data?.store ?? { username },
      products: data?.products ?? [],
      deliveryRates: data?.deliveryRates ?? [],
    };
  },

  validateCoupon: async (
    username: string,
    code: string,
    subtotal: number
  ): Promise<CouponValidateResult> => {
    const res = await apiClient.post(`${storePath(username)}/coupons/validate`, { code, subtotal });
    return unwrap<CouponValidateResult>(res.data);
  },

  createOrder: async (username: string, data: PublicOrderPayload): Promise<PublicOrderResult> => {
    const res = await apiClient.post(`${storePath(username)}/orders`, data);
    return unwrap<PublicOrderResult>(res.data);
  },
};
