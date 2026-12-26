import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database';
import { sendSuccess } from '../utils/response';

/**
 * GET /api/dashboard/stats
 * Returns statistics for the authenticated user's dashboard
 */
export async function getDashboardStats(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;

    const [
      totalProducts,
      outOfStockProducts,
      totalOrders,
      newOrders,
      recentOrders,
      salesAggregate,
      inventoryProducts,
      deliveredLast14,
      topProductGroups,
      lowStockProducts,
      deliveredForProfit,
      statusGroups,
    ] = await Promise.all([
      // Total products
      prisma.product.count({ where: { userId } }),

      // Out of stock products
      prisma.product.count({ where: { userId, isOutOfStock: true } }),

      // Total orders
      prisma.order.count({ where: { userId } }),

      // New (pending) orders
      prisma.order.count({ where: { userId, status: 'pending' } }),

      // Last 10 orders
      prisma.order.findMany({
        where: { userId },
        include: {
          product: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),

      // Total revenue from delivered orders
      prisma.order.aggregate({
        where: { userId, status: 'delivered' },
        _sum: { totalAmount: true },
      }),

      // Products for inventory valuation
      prisma.product.findMany({
        where: { userId },
        select: { costPrice: true, stockQuantity: true },
      }),

      // Delivered orders in the last 14 days (sales chart)
      prisma.order.findMany({
        where: {
          userId,
          status: 'delivered',
          createdAt: { gte: new Date(Date.now() - 13 * 24 * 60 * 60 * 1000) },
        },
        select: { createdAt: true, totalAmount: true },
      }),

      // Top products by delivered quantity
      prisma.order.groupBy({
        by: ['productId'],
        where: { userId, status: 'delivered' },
        _sum: { quantity: true, totalAmount: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 5,
      }),

      // Low-stock alert list (<= 5 units, still sellable)
      prisma.product.findMany({
        where: { userId, stockQuantity: { lte: 5 } },
        select: { id: true, name: true, stockQuantity: true },
        orderBy: { stockQuantity: 'asc' },
        take: 10,
      }),

      prisma.order.findMany({
        where: { userId, status: 'delivered' },
        select: {
          quantity: true, totalAmount: true, deliveryFee: true,
          product: { select: { costPrice: true } },
        },
      }),

      prisma.order.groupBy({
        by: ['status'],
        where: { userId },
        _count: { _all: true },
      }),
    ]);

    // Calculate inventory value
    const totalInventoryValue = inventoryProducts.reduce((acc, p) => {
      return acc + Number(p.costPrice) * p.stockQuantity;
    }, 0);

    // Build a continuous 14-day series (zero-filled)
    const salesLast14Days = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.now() - (13 - i) * 24 * 60 * 60 * 1000);
      return { date: d.toISOString().slice(0, 10), orders: 0, revenue: 0 };
    });
    const byDate = new Map(salesLast14Days.map((d) => [d.date, d]));
    for (const o of deliveredLast14) {
      const bucket = byDate.get(o.createdAt.toISOString().slice(0, 10));
      if (bucket) {
        bucket.orders += 1;
        bucket.revenue += Number(o.totalAmount);
      }
    }

    const topProductNames = await prisma.product.findMany({
      where: { id: { in: topProductGroups.map((g) => g.productId) } },
      select: { id: true, name: true },
    });
    const nameById = new Map(topProductNames.map((p) => [p.id, p.name]));
    const topProducts = topProductGroups.map((g) => ({
      productId: g.productId,
      name: nameById.get(g.productId) || `منتج #${g.productId}`,
      quantity: g._sum.quantity || 0,
      revenue: Number(g._sum.totalAmount || 0),
    }));

    // Gross profit on delivered orders: product margin only
    // (delivery fee is pass-through, excluded from both sides).
    const grossProfit = deliveredForProfit.reduce((acc, o) => {
      const productRevenue = Number(o.totalAmount) - Number(o.deliveryFee);
      return acc + productRevenue - Number(o.product.costPrice) * o.quantity;
    }, 0);
    const deliveredCount = deliveredForProfit.length;
    const averageOrderValue = deliveredCount
      ? Number(salesAggregate._sum.totalAmount || 0) / deliveredCount
      : 0;

    const ordersByStatus: Record<string, number> = {};
    for (const g of statusGroups) ordersByStatus[g.status] = g._count._all;

    sendSuccess(res, {
      salesLast14Days,
      topProducts,
      lowStockProducts,
      ordersByStatus,
      grossProfit,
      averageOrderValue,
      deliveredOrders: deliveredCount,
      totalProducts,
      outOfStockProducts,
      totalOrders,
      newOrders,
      totalRevenue: salesAggregate._sum.totalAmount || 0,
      inventoryValue: totalInventoryValue,
      recentOrders,
    });
  } catch (error) {
    next(error);
  }
}
