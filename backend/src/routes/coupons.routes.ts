import { Router } from 'express';
import {
  listCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  validateCoupon,
} from '../controllers/coupons.controller';
import { jwtAuth } from '../middleware/auth';

export const couponRoutes = Router();

// All coupon management routes require JWT authentication
couponRoutes.use(jwtAuth);

/**
 * @swagger
 * /api/coupons:
 *   get:
 *     tags: [Coupons]
 *     summary: List coupons
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: List of coupons
 */
couponRoutes.get('/', listCoupons);

/**
 * @swagger
 * /api/coupons:
 *   post:
 *     tags: [Coupons]
 *     summary: Create a coupon
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, type, value]
 *             properties:
 *               code:
 *                 type: string
 *                 example: WELCOME10
 *               type:
 *                 type: string
 *                 enum: [percent, fixed]
 *               value:
 *                 type: number
 *               minOrderAmount:
 *                 type: number
 *               usageLimit:
 *                 type: integer
 *                 nullable: true
 *               expiresAt:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               isActive:
 *                 type: boolean
 *     responses:
 *       201:
 *         description: Coupon created
 *       409:
 *         description: A coupon with this code already exists
 *       422:
 *         description: Validation error
 */
couponRoutes.post('/', createCoupon);

/**
 * @swagger
 * /api/coupons/validate:
 *   post:
 *     tags: [Coupons]
 *     summary: Validate a coupon code against a subtotal
 *     security:
 *       - BearerAuth: []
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
 */
couponRoutes.post('/validate', validateCoupon);

/**
 * @swagger
 * /api/coupons/{id}:
 *   patch:
 *     tags: [Coupons]
 *     summary: Update a coupon
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Coupon updated
 *       404:
 *         description: Coupon not found
 *       409:
 *         description: A coupon with this code already exists
 */
couponRoutes.patch('/:id', updateCoupon);

/**
 * @swagger
 * /api/coupons/{id}:
 *   delete:
 *     tags: [Coupons]
 *     summary: Delete a coupon
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Coupon deleted
 *       404:
 *         description: Coupon not found
 */
couponRoutes.delete('/:id', deleteCoupon);
