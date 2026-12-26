import { z } from 'zod';
import { normalizeCouponCode } from '../utils/coupon';

const COUPON_CODE_PATTERN = /^[A-Za-z0-9_-]+$/;
const COUPON_CODE_MESSAGE =
  'Coupon code may only contain letters, numbers, hyphens and underscores';

/** Code as set by the store owner on create/update: 3-32 chars, stored uppercase. */
export const couponCodeSchema = z
  .string()
  .trim()
  .min(3, 'Coupon code must be at least 3 characters')
  .max(32, 'Coupon code must not exceed 32 characters')
  .regex(COUPON_CODE_PATTERN, COUPON_CODE_MESSAGE)
  .transform(normalizeCouponCode);

/**
 * Code as typed by a customer (validate / order creation). Looser than
 * couponCodeSchema so a too-short guess yields "not found" from the
 * validation logic instead of a schema error.
 */
export const couponCodeInputSchema = z
  .string()
  .trim()
  .min(1, 'Coupon code is required')
  .max(32, 'Coupon code must not exceed 32 characters')
  .regex(COUPON_CODE_PATTERN, COUPON_CODE_MESSAGE)
  .transform(normalizeCouponCode);

/** Optional couponCode on order creation; empty string means "no coupon". */
export const optionalCouponCodeSchema = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  couponCodeInputSchema.optional()
);

/**
 * Cross-field rule shared by create (via superRefine) and update (checked
 * against the merged type/value in the controller).
 * Returns an error message, or null when the pair is valid.
 */
export function couponValueError(type: string, value: number): string | null {
  if (type === 'percent') {
    return value >= 1 && value <= 100
      ? null
      : 'Percent coupon value must be between 1 and 100';
  }
  if (type === 'fixed') {
    return value > 0 ? null : 'Fixed coupon value must be greater than 0';
  }
  return 'Coupon type must be either "percent" or "fixed"';
}

const couponFields = {
  code: couponCodeSchema,
  type: z.enum(['percent', 'fixed'], {
    errorMap: () => ({
      message: 'Coupon type must be either "percent" or "fixed"',
    }),
  }),
  value: z
    .number({ invalid_type_error: 'Coupon value must be a number' })
    .finite('Coupon value must be a finite number')
    .positive('Coupon value must be greater than 0')
    .max(100_000_000, 'Coupon value is too large'),
  minOrderAmount: z
    .number({ invalid_type_error: 'Minimum order amount must be a number' })
    .finite('Minimum order amount must be a finite number')
    .nonnegative('Minimum order amount cannot be negative')
    .max(100_000_000, 'Minimum order amount is too large')
    .optional(),
  usageLimit: z
    .number({ invalid_type_error: 'Usage limit must be a number' })
    .int('Usage limit must be an integer')
    .positive('Usage limit must be at least 1')
    .max(1_000_000, 'Usage limit is too large')
    .nullable()
    .optional(),
  expiresAt: z
    .string()
    .trim()
    .refine(
      (value) => !Number.isNaN(Date.parse(value)),
      'expiresAt must be a valid ISO date-time'
    )
    .nullable()
    .optional(),
  isActive: z.boolean().optional(),
};

export const createCouponSchema = z
  .object(couponFields)
  .superRefine((data, ctx) => {
    const error = couponValueError(data.type, data.value);
    if (error) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: error });
    }
  });

export const updateCouponSchema = z
  .object(couponFields)
  .partial()
  .superRefine((data, ctx) => {
    // Only checkable here when both fields are present; the controller
    // re-checks the merged type/value against the existing coupon.
    if (data.type !== undefined && data.value !== undefined) {
      const error = couponValueError(data.type, data.value);
      if (error) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: error });
      }
    }
  });

export const validateCouponSchema = z.object({
  code: couponCodeInputSchema,
  subtotal: z
    .number({ invalid_type_error: 'Subtotal must be a number' })
    .finite('Subtotal must be a finite number')
    .nonnegative('Subtotal cannot be negative')
    .max(100_000_000, 'Subtotal is too large'),
});

export type CreateCouponInput = z.infer<typeof createCouponSchema>;
export type UpdateCouponInput = z.infer<typeof updateCouponSchema>;
export type ValidateCouponInput = z.infer<typeof validateCouponSchema>;
