import apiClient from './client';
import { Customer } from '../types';

export const customersApi = {
  getCustomers: async (search?: string): Promise<{ success: boolean; data: { customers: Customer[]; total: number } }> => {
    const res = await apiClient.get('/customers', { params: search ? { search } : undefined });
    return res.data;
  },
};
