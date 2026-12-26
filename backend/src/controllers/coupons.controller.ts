import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database';
import {
  createCouponSchema,
  updateCouponSchema,
  validateCouponSchema,
  couponValueError,
} from '../validators/coupon.validator';
import { sendSuccess, sendCreated } from '../utils/response';
import { AppError } from '../middleware/errorHandler';
import {
  evaluateCoupon,
  normalizeCouponCode,
  type CouponEvaluation,
} from '../utils/coupon';

/**
 * Shared coupon check used by the admin validate endpoint and the public
 * storefront. Business-invalid coupons (unknown, expired, exhausted, ...)
 * return { valid: false, discountAmount: 0, message, code } rather than
 * throwing, so storefront UIs can render the message directly.
 */
export async function validateCouponForUser(
  userId: number,
  code: string,
  subtotal: number
): Promise<CouponEvaluation> {
  const coupon = await prisma.coupon.findUnique({
    where: { userId_code: { userId, code: normalizeCouponCode(code) } },
  });
  return evaluateCoupon(coupon, subtotal);
}

function parseCouponId(req: Request): number {
  const id = parseInt(req.params.id as string, 10);
  if (isNaN(id)) {
    throw new AppError('Invalid coupon ID.', 400, 'INVALID_ID');
  }
  return id;
}

/**
 * GET /api/coupons
 */
export async function listCoupons(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const coupons = await prisma.coupon.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    sendSuccess(res, coupons);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/coupons
 */
export async function createCoupon(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const input = createCouponSchema.parse(req.body);

    const existing = await prisma.coupon.findUnique({
      where: { userId_code: { userId, code: input.code } },
    });
    if (existing) {
      throw new AppError(
        'A coupon with this code already exists.',
        409,
        'COUPON_CODE_EXISTS'
      );
    }

    const coupon = await prisma.coupon.create({
      data: {
        userId,
        code: input.code,
        type: input.type,
        value: input.value,
        minOrderAmount: input.minOrderAmount ?? 0,
        usageLimit: input.usageLimit ?? null,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        isActive: input.isActive ?? true,
      },
    });

    sendCreated(res, coupon, 'Coupon created successfully.');
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/coupons/:id
 */
export async function updateCoupon(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const id = parseCouponId(req);
    const input = updateCouponSchema.parse(req.body);

    const existing = await prisma.coupon.findFirst({
      where: { id, userId }, // userId enforces tenant isolation
    });
    if (!existing) {
      throw new AppError('Coupon not found.', 404, 'NOT_FOUND');
    }

    // Cross-field rule against the merged type/value (e.g. switching a
    // fixed 500 DZD coupon to percent without lowering the value).
    const valueError = couponValueError(
      input.type ?? existing.type,
      input.value ?? existing.value
    );
    if (valueError) {
      throw new AppError(`Validation error: value: ${valueError}`, 422, 'VALIDATION_ERROR');
    }

    if (input.code !== undefined && input.code !== existing.code) {
      const duplicate = await prisma.coupon.findUnique({
        where: { userId_code: { userId, code: input.code } },
      });
      if (duplicate) {
        throw new AppError(
          'A coupon with this code already exists.',
          409,
          'COUPON_CODE_EXISTS'
        );
      }
    }

    const coupon = await prisma.coupon.update({
      where: { id },
      data: {
        ...(input.code !== undefined && { code: input.code }),
        ...(input.type !== undefined && { type: input.type }),
        ...(input.value !== undefined && { value: input.value }),
        ...(input.minOrderAmount !== undefined && {
          minOrderAmount: input.minOrderAmount,
        }),
        // usageLimit / expiresAt are nullable: explicit null clears them.
        ...(input.usageLimit !== undefined && { usageLimit: input.usageLimit }),
        ...(input.expiresAt !== undefined && {
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
        }),
        ...(input.isActive !== undefined && { isActive: input.isActive }),
      },
    });

    sendSuccess(res, coupon, 'Coupon updated successfully.');
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/coupons/:id
 * Orders keep their couponCode/discountAmount snapshot; only future use
 * of the code stops.
 */
export async function deleteCoupon(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const id = parseCouponId(req);

    const existing = await prisma.coupon.findFirst({
      where: { id, userId },
    });
    if (!existing) {
      throw new AppError('Coupon not found.', 404, 'NOT_FOUND');
    }

    await prisma.coupon.delete({ where: { id } });

    sendSuccess(res, null, 'Coupon deleted successfully.');
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/coupons/validate  { code, subtotal }
 * -> { valid, discountAmount, message, code? }
 */
export async function validateCoupon(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user!.id;
    const input = validateCouponSchema.parse(req.body);
    const result = await validateCouponForUser(userId, input.code, input.subtotal);
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
}
