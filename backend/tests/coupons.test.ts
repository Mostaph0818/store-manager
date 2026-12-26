import {
  calculateDiscount,
  evaluateCoupon,
  normalizeCouponCode,
  roundMoney,
  type CouponLike,
} from '../src/utils/coupon';

function makeCoupon(overrides: Partial<CouponLike> = {}): CouponLike {
  return {
    code: 'WELCOME10',
    type: 'percent',
    value: 10,
    minOrderAmount: 0,
    usageLimit: null,
    usageCount: 0,
    expiresAt: null,
    isActive: true,
    ...overrides,
  };
}

describe('coupon code normalization', () => {
  it('trims and uppercases', () => {
    expect(normalizeCouponCode('  welcome10 ')).toBe('WELCOME10');
    expect(normalizeCouponCode('Sale-2026_x')).toBe('SALE-2026_X');
  });
});

describe('roundMoney', () => {
  it('rounds to 2 decimals', () => {
    expect(roundMoney(10.006)).toBe(10.01);
    expect(roundMoney(10.004)).toBe(10);
    expect(roundMoney(99.999)).toBe(100);
  });
});

describe('calculateDiscount', () => {
  it('percent: subtotal * value / 100', () => {
    expect(calculateDiscount({ type: 'percent', value: 10 }, 2000)).toBe(200);
    expect(calculateDiscount({ type: 'percent', value: 100 }, 2000)).toBe(2000);
    expect(calculateDiscount({ type: 'percent', value: 15 }, 999)).toBe(149.85);
  });

  it('fixed: flat amount', () => {
    expect(calculateDiscount({ type: 'fixed', value: 500 }, 2000)).toBe(500);
  });

  it('caps the discount at the subtotal', () => {
    expect(calculateDiscount({ type: 'fixed', value: 5000 }, 2000)).toBe(2000);
    expect(calculateDiscount({ type: 'percent', value: 150 }, 2000)).toBe(2000);
  });

  it('returns 0 for non-positive subtotals and unknown types', () => {
    expect(calculateDiscount({ type: 'percent', value: 10 }, 0)).toBe(0);
    expect(calculateDiscount({ type: 'fixed', value: 500 }, -100)).toBe(0);
    expect(calculateDiscount({ type: 'bogus', value: 500 }, 2000)).toBe(0);
  });
});

describe('evaluateCoupon', () => {
  const now = new Date('2026-12-26T12:00:00.000Z');

  it('accepts a valid percent coupon', () => {
    const result = evaluateCoupon(makeCoupon(), 2000, now);
    expect(result.valid).toBe(true);
    expect(result.discountAmount).toBe(200);
    expect(result.code).toBeUndefined();
  });

  it('accepts a valid fixed coupon and caps it at the subtotal', () => {
    const result = evaluateCoupon(
      makeCoupon({ type: 'fixed', value: 5000 }),
      2000,
      now
    );
    expect(result.valid).toBe(true);
    expect(result.discountAmount).toBe(2000);
  });

  it('rejects an unknown code', () => {
    const result = evaluateCoupon(null, 2000, now);
    expect(result.valid).toBe(false);
    expect(result.discountAmount).toBe(0);
    expect(result.code).toBe('COUPON_NOT_FOUND');
  });

  it('rejects an inactive coupon', () => {
    const result = evaluateCoupon(makeCoupon({ isActive: false }), 2000, now);
    expect(result.valid).toBe(false);
    expect(result.code).toBe('COUPON_INACTIVE');
  });

  it('rejects an expired coupon (Date and ISO string forms)', () => {
    const past = new Date('2026-12-25T12:00:00.000Z');
    expect(evaluateCoupon(makeCoupon({ expiresAt: past }), 2000, now).code).toBe(
      'COUPON_EXPIRED'
    );
    expect(
      evaluateCoupon(makeCoupon({ expiresAt: past.toISOString() }), 2000, now).code
    ).toBe('COUPON_EXPIRED');
    // Expiring exactly now counts as expired; future expiry is fine.
    expect(evaluateCoupon(makeCoupon({ expiresAt: now }), 2000, now).code).toBe(
      'COUPON_EXPIRED'
    );
    const future = new Date('2026-12-27T12:00:00.000Z');
    expect(evaluateCoupon(makeCoupon({ expiresAt: future }), 2000, now).valid).toBe(
      true
    );
  });

  it('rejects an exhausted coupon but allows one use below the limit', () => {
    expect(
      evaluateCoupon(makeCoupon({ usageLimit: 5, usageCount: 5 }), 2000, now).code
    ).toBe('COUPON_EXHAUSTED');
    expect(
      evaluateCoupon(makeCoupon({ usageLimit: 5, usageCount: 4 }), 2000, now).valid
    ).toBe(true);
    expect(
      evaluateCoupon(makeCoupon({ usageLimit: null, usageCount: 9999 }), 2000, now)
        .valid
    ).toBe(true);
  });

  it('enforces the minimum order amount', () => {
    const coupon = makeCoupon({ minOrderAmount: 3000 });
    const below = evaluateCoupon(coupon, 2999.99, now);
    expect(below.valid).toBe(false);
    expect(below.code).toBe('COUPON_MIN_ORDER_NOT_MET');
    expect(evaluateCoupon(coupon, 3000, now).valid).toBe(true);
  });

  it('rejects unknown coupon types and invalid subtotals', () => {
    expect(evaluateCoupon(makeCoupon({ type: 'bogus' }), 2000, now).code).toBe(
      'COUPON_INVALID'
    );
    expect(evaluateCoupon(makeCoupon(), -1, now).code).toBe('COUPON_INVALID');
    expect(evaluateCoupon(makeCoupon(), NaN, now).code).toBe('COUPON_INVALID');
  });
});
