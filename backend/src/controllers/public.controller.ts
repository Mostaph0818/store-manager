import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database';
import { createOrderSchema } from '../validators/order.validator';
import { validateCouponSchema } from '../validators/coupon.validator';
import { sendSuccess, sendCreated } from '../utils/response';
import { AppError } from '../middleware/errorHandler';
import { createOrderTransaction } from './orders.controller';
import { validateCouponForUser } from './coupons.controller';

/**
 * Public storefront API (no auth). Everything here is scoped to the store
 * owner resolved from :username and only ever selects public-safe fields —
 * never costPrice, email, apiKey or passwordHash.
 */
async function resolveStore(username: string): Promise<{ id: number; username: string }> {
  const user = await prisma.user.findFirst({
    where: { username: { equals: username, mode: 'insensitive' } },
    select: { id: true, username: true },
  });
  if (!user) {
    throw new AppError('Store not found.', 404, 'STORE_NOT_FOUND');
  }
  return user;
}

/**
 * GET /api/public/store/:username
 */
export async function getPublicStore(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const store = await resolveStore(req.params.username as string);

    const [products, deliveryRates] = await Promise.all([
      prisma.product.findMany({
        where: { userId: store.id },
        select: {
          id: true,
          name: true,
          description: true,
          category: true,
          imageUrl: true,
          sellingPrice: true,
          stockQuantity: true,
          isOutOfStock: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.deliveryRate.findMany({
        where: { userId: store.id },
        select: {
          wilayaCode: true,
          wilayaName: true,
          homeDeliveryPrice: true,
          deskDeliveryPrice: true,
        },
        orderBy: { wilayaCode: 'asc' },
      }),
    ]);

    sendSuccess(res, {
      store: { username: store.username },
      products,
      deliveryRates,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/public/store/:username/coupons/validate  { code, subtotal }
 * -> { valid, discountAmount, message, code? }
 */
export async function validatePublicCoupon(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const store = await resolveStore(req.params.username as string);
    const input = validateCouponSchema.parse(req.body);
    const result = await validateCouponForUser(store.id, input.code, input.subtotal);
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/public/store/:username/orders
 * Same body as POST /api/orders (incl. optional couponCode). Prices,
 * delivery fee and discount are always computed server-side. The response
 * intentionally exposes only the order summary a customer needs.
 */
export async function createPublicOrder(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const store = await resolveStore(req.params.username as string);
    const input = createOrderSchema.parse(req.body);
    const order = await createOrderTransaction(store.id, input);

    sendCreated(
      res,
      {
        orderId: order.id,
        totalAmount: order.totalAmount,
        discountAmount: order.discountAmount,
        status: order.status,
      },
      'Order created successfully.'
    );
  } catch (error) {
    next(error);
  }
}
