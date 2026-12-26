import { Router } from 'express';
import {
  getPublicStore,
  validatePublicCoupon,
  createPublicOrder,
} from '../controllers/public.controller';
import { publicPostLimiter } from '../middleware/rateLimiter';

export const publicRoutes = Router();

// No auth: this is the customer-facing storefront. GETs fall under the
// default API limiter (see routes/index.ts); POSTs get the stricter
// publicPostLimiter (30 req / 15 min / IP).

/**
 * @swagger
 * /api/public/store/{username}:
 *   get:
 *     tags: [Public Storefront]
 *     summary: Public store page (products + delivery rates)
 *     parameters:
 *       - in: path
 *         name: username
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: "{ store: { username }, products, deliveryRates }"
 *       404:
 *         description: Store not found
 */
publicRoutes.get('/store/:username', getPublicStore);

/**
 * @swagger
 * /api/public/store/{username}/coupons/validate:
 *   post:
 *     tags: [Public Storefront]
 *     summary: Validate a coupon code for a store
 *     parameters:
 *       - in: path
 *         name: username
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, subtotal]
 *             properties:
 *               code:
 *                 type: string
 *               subtotal:
 *                 type: number
 *     responses:
 *       200:
 *         description: "{ valid, discountAmount, message, code? }"
 *       404:
 *         description: Store not found
 */
publicRoutes.post(
  '/store/:username/coupons/validate',
  publicPostLimiter,
  validatePublicCoupon
);

/**
 * @swagger
 * /api/public/store/{username}/orders:
 *   post:
 *     tags: [Public Storefront]
 *     summary: Place an order on a public store
 *     parameters:
 *       - in: path
 *         name: username
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [customerName, customerPhone, wilayaCode, address, productId, quantity, deliveryType]
 *             properties:
 *               customerName:
 *                 type: string
 *               customerPhone:
 *                 type: string
 *               wilayaCode:
 *                 type: string
 *               address:
 *                 type: string
 *               productId:
 *                 type: integer
 *               quantity:
 *                 type: integer
 *               deliveryType:
 *                 type: string
 *                 enum: [home, desk]
 *               couponCode:
 *                 type: string
 *     responses:
 *       201:
 *         description: "{ orderId, totalAmount, discountAmount, status }"
 *       404:
 *         description: Store, product or delivery rate not found
 *       422:
 *         description: Insufficient stock or invalid coupon
 */
publicRoutes.post('/store/:username/orders', publicPostLimiter, createPublicOrder);
