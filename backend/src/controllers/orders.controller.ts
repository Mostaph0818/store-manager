import { Request, Response, NextFunction } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import {
  evaluateCoupon,
  normalizeCouponCode,
  roundMoney,
} from '../utils/coupon';
import {
  createOrderSchema,
  updateOrderStatusSchema,
} from '../validators/order.validator';
import { sendSuccess, sendCreated } from '../utils/response';
import { AppError } from '../middleware/errorHandler';

export type OrderStatus = 'pending' | 'processing' | 'out_for_delivery' | 'delivered' | 'cancelled';

/**
 * Atomically claim one coupon use inside an order transaction.
 * The conditional updateMany re-checks active/expiry/usage-limit against
 * the live row, so two concurrent orders cannot both take the last use:
 * the loser matches 0 rows and the whole transaction rolls back.
 * (Prisma cannot compare usageCount < usageLimit column-to-column, so the
 * fetched usageLimit is passed as a constant; the condition is still
 * evaluated against the current row at update time.)
 */
async function claimCouponUsage(
  tx: Prisma.TransactionClient,
  coupon: { id: number; userId: number; code: string; usageLimit: number | null },
  now: Date = new Date()
): Promise<void> {
  const claimed = await tx.coupon.updateMany({
    where: {
      id: coupon.id,
      userId: coupon.userId,
      code: coupon.code,
      isActive: true,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      ...(coupon.usageLimit !== null && {
        usageCount: { lt: coupon.usageLimit },
      }),
    },
    data: { usageCount: { increment: 1 } },
  });
  if (claimed.count === 0) {
    throw new AppError(
      'Coupon is no longer available (inactive, expired, or usage limit reached).',
      422,
      'COUPON_EXHAUSTED'
    );
  }
}

/**
 * Release one coupon use when an order is cancelled. Floored at 0 and a
 * no-op if the coupon was deleted in the meantime (the order keeps its
 * couponCode/discountAmount snapshot either way).
 */
async function releaseCouponUsage(
  tx: Prisma.TransactionClient,
  userId: number,
  couponCode: string
): Promise<void> {
  await tx.coupon.updateMany({
    where: { userId, code: couponCode, usageCount: { gt: 0 } },
    data: { usageCount: { decrement: 1 } },
  });
}

/**
 * GET /api/orders
 * List orders with filtering and sorting
 */
export async function listOrders(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const {
      status,
      wilayaCode,
      search,
      sortOrder = 'desc',
      page = '1',
      limit = '20',
    } = req.query as Record<string, string>;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(Math.max(1, parseInt(limit, 10) || 20), 100);
    const skip = (pageNum - 1) * limitNum;

    const where: Record<string, unknown> = { userId };

    if (status) {
      where.status = status;
    }
    if (wilayaCode) {
      where.wilayaCode = wilayaCode;
    }
    if (search) {
      where.OR = [
        { customerName: { contains: search, mode: 'insensitive' } },
        { customerPhone: { contains: search } },
      ];
    }

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where: where as any,
        include: {
          product: { select: { id: true, name: true } },
        },
        orderBy: {
          createdAt: sortOrder === 'asc' ? 'asc' : 'desc',
        },
        skip,
        take: limitNum,
      }),
      prisma.order.count({ where: where as any }),
    ]);

    sendSuccess(res, {
      orders,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/orders/:id
 */
export async function getOrder(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const id = parseInt((req.params.id as string), 10);

    if (isNaN(id)) {
      throw new AppError('Invalid order ID.', 400, 'INVALID_ID');
    }

    const order = await prisma.order.findFirst({
      where: { id, userId },
      include: {
        product: { select: { id: true, name: true, sellingPrice: true } },
      },
    });

    if (!order) {
      throw new AppError('Order not found.', 404, 'NOT_FOUND');
    }

    sendSuccess(res, order);
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/orders/:id/status
 * Update order status, with stock restoration on cancellation
 */
export async function updateOrderStatus(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const id = parseInt((req.params.id as string), 10);

    if (isNaN(id)) {
      throw new AppError('Invalid order ID.', 400, 'INVALID_ID');
    }

    const { status } = updateOrderStatusSchema.parse(req.body);

    // Fetch the order within a transaction to prevent race conditions
    const updatedOrder = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id, userId },
      });

      if (!order) {
        throw new AppError('Order not found.', 404, 'NOT_FOUND');
      }

      // Prevent updating an already-cancelled order
      if (order.status === 'cancelled' && status === 'cancelled') {
        throw new AppError(
          'Order is already cancelled.',
          409,
          'ALREADY_CANCELLED'
        );
      }

      // Restore stock when cancelling a non-cancelled order
      if (status === 'cancelled' && order.status !== 'cancelled') {
        await tx.product.update({
          where: { id: order.productId },
          data: {
            stockQuantity: { increment: order.quantity },
            isOutOfStock: false,
          },
        });

        // Give the coupon use back (floored at 0).
        if (order.couponCode) {
          await releaseCouponUsage(tx, userId, order.couponCode);
        }
      }

      // If re-activating a cancelled order, deduct stock again
      if (order.status === 'cancelled' && status !== 'cancelled') {
        const product = await tx.product.findUnique({
          where: { id: order.productId },
        });

        if (!product || product.stockQuantity < order.quantity) {
          throw new AppError(
            'Insufficient stock to reactivate this order.',
            422,
            'INSUFFICIENT_STOCK'
          );
        }

        // Atomic conditional decrement: safe under concurrent orders.
        const deducted = await tx.product.updateMany({
          where: { id: order.productId, stockQuantity: { gte: order.quantity } },
          data: { stockQuantity: { decrement: order.quantity } },
        });
        if (deducted.count === 0) {
          throw new AppError(
            'Insufficient stock to reactivate this order.',
            422,
            'INSUFFICIENT_STOCK'
          );
        }
        const after = await tx.product.findUnique({
          where: { id: order.productId },
          select: { stockQuantity: true },
        });
        await tx.product.update({
          where: { id: order.productId },
          data: { isOutOfStock: (after?.stockQuantity ?? 0) === 0 },
        });

        // Re-claim the coupon use released on cancellation, with the same
        // conditional check as order creation: if the coupon has since
        // been deleted, deactivated, expired or exhausted, reactivation
        // fails and the transaction (incl. the stock deduction) rolls back.
        if (order.couponCode) {
          const coupon = await tx.coupon.findUnique({
            where: { userId_code: { userId, code: order.couponCode } },
          });
          if (!coupon) {
            throw new AppError(
              'Coupon used by this order no longer exists.',
              422,
              'COUPON_INVALID'
            );
          }
          await claimCouponUsage(tx, coupon);
        }
      }

      return tx.order.update({
        where: { id },
        data: { status },
        include: {
          product: { select: { id: true, name: true } },
        },
      });
    });

    sendSuccess(res, updatedOrder, 'Order status updated successfully.');
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/orders
 */
export async function createOrderDashboard(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const input = createOrderSchema.parse(req.body);
    const order = await createOrderTransaction(userId, input);
    sendCreated(res, order, 'Order created successfully.');
  } catch (error) {
    next(error);
  }
}

/**
 * Shared order creation transaction used by the dashboard, the n8n API
 * and the public storefront.
 */
export async function createOrderTransaction(
  userId: number,
  input: {
    customerName: string;
    customerPhone: string;
    wilayaCode: string;
    address: string;
    productId: number;
    quantity: number;
    deliveryType: 'home' | 'desk';
    couponCode?: string;
  }
) {
  return prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({
      where: { id: input.productId, userId },
    });

    if (!product) {
      // Neutral wording: this transaction also serves the public storefront.
      throw new AppError('Product not found.', 404, 'PRODUCT_NOT_FOUND');
    }

    if (input.quantity <= 0) {
      throw new AppError('Quantity must be at least 1.', 422, 'INVALID_QUANTITY');
    }

    if (product.isOutOfStock || product.stockQuantity < input.quantity) {
      throw new AppError(
        `Insufficient stock. Available: ${product.stockQuantity}, Requested: ${input.quantity}.`,
        422,
        'INSUFFICIENT_STOCK'
      );
    }

    // Get delivery rate from DB — never trust client-provided prices
    const deliveryRate = await tx.deliveryRate.findUnique({
      where: {
        userId_wilayaCode: { userId, wilayaCode: input.wilayaCode },
      },
    });

    if (!deliveryRate) {
      throw new AppError(
        `Delivery rate not found for wilaya code: ${input.wilayaCode}.`,
        404,
        'DELIVERY_RATE_NOT_FOUND'
      );
    }

    const unitPrice = Number(product.sellingPrice);
    const deliveryFee =
      input.deliveryType === 'home'
        ? Number(deliveryRate.homeDeliveryPrice)
        : Number(deliveryRate.deskDeliveryPrice);

    const subtotal = roundMoney(unitPrice * input.quantity);

    // Optional coupon: validate against the subtotal, then atomically
    // claim one use in this same transaction (rolls back with the order
    // if anything later fails, e.g. the stock deduction).
    let couponCode: string | null = null;
    let discountAmount = 0;
    const requestedCode = input.couponCode
      ? normalizeCouponCode(input.couponCode)
      : '';
    if (requestedCode) {
      const coupon = await tx.coupon.findUnique({
        where: { userId_code: { userId, code: requestedCode } },
      });
      const evaluation = evaluateCoupon(coupon, subtotal);
      if (!coupon || !evaluation.valid) {
        throw new AppError(
          evaluation.message,
          422,
          evaluation.code ?? 'COUPON_INVALID'
        );
      }
      await claimCouponUsage(tx, coupon);
      couponCode = coupon.code;
      discountAmount = evaluation.discountAmount;
    }

    const totalAmount = roundMoney(subtotal - discountAmount + deliveryFee);

    // Create the order
    const order = await tx.order.create({
      data: {
        userId,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        wilayaCode: input.wilayaCode,
        wilayaName: deliveryRate.wilayaName,
        address: input.address,
        productId: product.id,
        quantity: input.quantity,
        productUnitPrice: unitPrice,
        deliveryType: input.deliveryType,
        deliveryFee,
        couponCode,
        discountAmount,
        totalAmount,
        status: 'pending',
      },
      include: {
        product: { select: { id: true, name: true } },
      },
    });

    // Deduct stock atomically: the conditional update prevents overselling
    // when two orders for the last units arrive at the same time.
    const deducted = await tx.product.updateMany({
      where: { id: product.id, stockQuantity: { gte: input.quantity } },
      data: { stockQuantity: { decrement: input.quantity } },
    });
    if (deducted.count === 0) {
      throw new AppError(
        'Insufficient stock for this order.',
        422,
        'INSUFFICIENT_STOCK'
      );
    }
    const after = await tx.product.findUnique({
      where: { id: product.id },
      select: { stockQuantity: true },
    });
    await tx.product.update({
      where: { id: product.id },
      data: { isOutOfStock: (after?.stockQuantity ?? 0) === 0 },
    });

    return order;
  });
}
