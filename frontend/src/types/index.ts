export interface User {
  id: number;
  username: string;
  email: string;
  hasApiKey?: boolean;
  createdAt?: string;
}

export interface Product {
  id: number;
  userId: number;
  name: string;
  description?: string | null;
  barcode?: string | null;
  category?: string | null;
  imageUrl?: string | null;
  costPrice: number | string;
  sellingPrice: number | string;
  stockQuantity: number;
  isOutOfStock: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryRate {
  id: number;
  userId: number;
  wilayaCode: string;
  wilayaName: string;
  homeDeliveryPrice: number | string;
  deskDeliveryPrice: number | string;
  createdAt?: string;
  updatedAt?: string;
}

export type OrderStatus = 'pending' | 'processing' | 'out_for_delivery' | 'delivered' | 'cancelled';

export interface Order {
  id: number;
  userId: number;
  customerName: string;
  customerPhone: string;
  wilayaCode: string;
  wilayaName: string;
  address: string;
  productId: number;
  quantity: number;
  productUnitPrice: number | string;
  deliveryType: 'home' | 'desk';
  deliveryFee: number | string;
  couponCode?: string | null;
  discountAmount?: number | string;
  totalAmount: number | string;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  product?: {
    id: number;
    name: string;
    sellingPrice?: number | string;
  };
}

export interface Customer {
  name: string; phone: string; wilayaName: string;
  orders: number; deliveredOrders: number; totalSpent: number; lastOrderAt: string;
}

export interface SalesDay { date: string; orders: number; revenue: number; }
export interface TopProduct { productId: number; name: string; quantity: number; revenue: number; }
export interface LowStockProduct { id: number; name: string; stockQuantity: number; }

export interface DashboardStats {
  salesLast14Days?: SalesDay[];
  topProducts?: TopProduct[];
  lowStockProducts?: LowStockProduct[];
  ordersByStatus?: Record<string, number>;
  grossProfit?: number;
  averageOrderValue?: number;
  deliveredOrders?: number;
  totalProducts: number;
  outOfStockProducts: number;
  totalOrders: number;
  newOrders: number;
  totalRevenue: number | string;
  inventoryValue: number | string;
  recentOrders: Order[];
}

export type CouponType = 'percent' | 'fixed';

export interface Coupon {
  id: number;
  code: string;
  type: CouponType;
  value: number | string;
  minOrderAmount: number | string;
  usageLimit: number | null;
  usageCount: number;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CouponValidateResult {
  valid: boolean;
  discountAmount: number;
  message?: string;
  /** Rejection reason code when valid is false (e.g. COUPON_EXPIRED) */
  code?: string;
}

export interface PublicProduct {
  id: number;
  name: string;
  description?: string | null;
  category?: string | null;
  imageUrl?: string | null;
  sellingPrice: number | string;
  stockQuantity: number;
  isOutOfStock: boolean;
}

export interface PublicDeliveryRate {
  wilayaCode: string;
  wilayaName: string;
  homeDeliveryPrice: number | string;
  deskDeliveryPrice: number | string;
}

export interface PublicStoreData {
  store: { username: string };
  products: PublicProduct[];
  deliveryRates: PublicDeliveryRate[];
}

export interface PublicOrderResult {
  orderId: number;
  totalAmount: number | string;
  discountAmount?: number | string;
  status: OrderStatus;
}

export interface Pagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
