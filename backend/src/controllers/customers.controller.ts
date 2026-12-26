import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database';
import { sendSuccess } from '../utils/response';

/**
 * GET /api/customers
 * Customer directory derived from orders (grouped by phone, like
 * Shopify/WooCommerce customer lists): order count, delivered spend,
 * last order date and wilaya. Supports ?search= by name or phone.
 */
export async function getCustomers(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const orders = await prisma.order.findMany({
      where: {
        userId,
        ...(search
          ? {
              OR: [
                { customerName: { contains: search, mode: 'insensitive' as const } },
                { customerPhone: { contains: search } },
              ],
            }
          : {}),
      },
      select: {
        customerName: true,
        customerPhone: true,
        wilayaName: true,
        totalAmount: true,
        status: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });

    const byPhone = new Map<string, {
      name: string; phone: string; wilayaName: string;
      orders: number; deliveredOrders: number; totalSpent: number; lastOrderAt: Date;
    }>();
    for (const o of orders) {
      const c = byPhone.get(o.customerPhone) || {
        name: o.customerName, phone: o.customerPhone, wilayaName: o.wilayaName,
        orders: 0, deliveredOrders: 0, totalSpent: 0, lastOrderAt: o.createdAt,
      };
      c.orders += 1;
      if (o.status === 'delivered') {
        c.deliveredOrders += 1;
        c.totalSpent += Number(o.totalAmount);
      }
      byPhone.set(o.customerPhone, c);
    }

    const customers = [...byPhone.values()].sort((a, b) => b.totalSpent - a.totalSpent);
    sendSuccess(res, { customers, total: customers.length });
  } catch (error) {
    next(error);
  }
}
