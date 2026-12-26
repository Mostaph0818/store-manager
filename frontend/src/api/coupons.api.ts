import apiClient from './client';
import { Coupon, CouponType, CouponValidateResult } from '../types';

export interface CouponPayload {
  code: string;
  type: CouponType;
  value: number;
  minOrderAmount: number;
  usageLimit: number | null;
  expiresAt: string | null;
  isActive: boolean;
}

// Other modules return the { success, data } envelope; the coupons contract is
// specified as bare payloads ({ coupons: [...] }). Accept both shapes.
const unwrap = <T,>(body: unknown): T => {
  if (body && typeof body === 'object' && 'data' in body) {
    return (body as { data: T }).data;
  }
  return body as T;
};

export const couponsApi = {
  getAll: async (): Promise<Coupon[]> => {
    const res = await apiClient.get('/coupons');
    const data = unwrap<{ coupons: Coupon[] } | Coupon[]>(res.data);
    if (Array.isArray(data)) return data;
    return data?.coupons ?? [];
  },

  create: async (data: CouponPayload): Promise<Coupon> => {
    const res = await apiClient.post('/coupons', data);
    return unwrap<Coupon>(res.data);
  },

  update: async (id: number, data: Partial<CouponPayload>): Promise<Coupon> => {
    const res = await apiClient.patch(`/coupons/${id}`, data);
    return unwrap<Coupon>(res.data);
  },

  delete: async (id: number): Promise<void> => {
    await apiClient.delete(`/coupons/${id}`);
  },

  validate: async (code: string, subtotal: number): Promise<CouponValidateResult> => {
    const res = await apiClient.post('/coupons/validate', { code, subtotal });
    return unwrap<CouponValidateResult>(res.data);
  },
};
