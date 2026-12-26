/**
 * Pure coupon logic (no DB access) so it can be unit-tested directly and
 * shared by the admin validate endpoint, the public storefront, and order
 * creation. DB lookups / atomic usage increments live in the controllers.
 */

export type CouponType = 'percent' | 'fixed';

/** Structural subset of the Prisma Coupon model used by the logic below. */
export interface CouponLike {
  code: string;
  type: string;
  value: number;
  minOrderAmount: number;
  usageLimit: number | null;
  usageCount: number;
  expiresAt: Date | string | null;
  isActive: boolean;
}

export type CouponRejectionCode =
  | 'COUPON_NOT_FOUND'
  | 'COUPON_INACTIVE'
  | 'COUPON_EXPIRED'
  | 'COUPON_EXHAUSTED'
  | 'COUPON_MIN_ORDER_NOT_MET'
  | 'COUPON_INVALID';

export interface CouponEvaluation {
  valid: boolean;
  /** Discount in DZD, rounded to 2 decimals; 0 when invalid. */
  discountAmount: number;
  message: string;
  /** Present only when valid === false. */
  code?: CouponRejectionCode;
}

/** Coupon codes are stored and compared uppercase. */
export function normalizeCouponCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Round a money amount to 2 decimals. */
export function roundMoney(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

/**
 * Discount for a coupon against a subtotal (product total, before delivery).
 * Percent: subtotal * value / 100. Fixed: value. Always capped at the
 * subtotal so an order total can never go below the delivery fee.
 */
export function calculateDiscount(
  coupon: Pick<CouponLike, 'type' | 'value'>,
  subtotal: number
): number {
  if (!Number.isFinite(subtotal) || subtotal <= 0) return 0;
  const raw =
    coupon.type === 'percent'
      ? (subtotal * coupon.value) / 100
      : coupon.type === 'fixed'
        ? coupon.value
        : 0;
  return roundMoney(Math.min(Math.max(raw, 0), subtotal));
}

function reject(
  code: CouponRejectionCode,
  message: string
): CouponEvaluation {
  return { valid: false, discountAmount: 0, message, code };
}

/**
 * Validate a coupon (already fetched for the right tenant, or null when no
 * coupon with that code exists for the tenant) against a subtotal.
 */
export function evaluateCoupon(
  coupon: CouponLike | null | undefined,
  subtotal: number,
  now: Date = new Date()
): CouponEvaluation {
  if (!coupon) {
    return reject('COUPON_NOT_FOUND', 'Coupon code not found.');
  }
  if (coupon.type !== 'percent' && coupon.type !== 'fixed') {
    return reject('COUPON_INVALID', 'Coupon is not valid.');
  }
  if (!coupon.isActive) {
    return reject('COUPON_INACTIVE', 'Coupon is not active.');
  }
  if (coupon.expiresAt !== null) {
    const expiresAt = new Date(coupon.expiresAt);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) {
      return reject('COUPON_EXPIRED', 'Coupon has expired.');
    }
  }
  if (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit) {
    return reject('COUPON_EXHAUSTED', 'Coupon usage limit has been reached.');
  }
  if (!Number.isFinite(subtotal) || subtotal < 0) {
    return reject('COUPON_INVALID', 'Invalid order amount.');
  }
  if (subtotal < coupon.minOrderAmount) {
    return reject(
      'COUPON_MIN_ORDER_NOT_MET',
      `Coupon requires a minimum order amount of ${coupon.minOrderAmount}.`
    );
  }
  return {
    valid: true,
    discountAmount: calculateDiscount(coupon, subtotal),
    message: 'Coupon applied successfully.',
  };
}
