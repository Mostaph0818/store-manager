const express = require('express');
const cors = require('cors');
const serverless = require('serverless-http');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const app = express();

// PostgreSQL connection pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Middleware
// CORS: explicit CORS_ORIGIN allowlist (comma-separated) plus any
// https://<app>.vercel.app frontend deployment, plus localhost dev when
// CORS_ORIGIN is unset. The matched origin is reflected — never '*',
// which is invalid together with credentials: true. Disallowed origins
// get a clean JSON 403 via the error handler below.
const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)
  : ['http://localhost:5173', 'http://localhost:3001'];
const VERCEL_ORIGIN_PATTERN = /^https:\/\/[a-z0-9-]+\.vercel\.app$/i;
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin.replace(/\/+$/, '')) || VERCEL_ORIGIN_PATTERN.test(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true
}));
app.use(express.json());
app.use(async (_req, _res, next) => { await ensureSchema(); next(); });

// Helper: execute query
async function query(text, params) {
  const client = await pool.connect();
  try {
    return await client.query(text, params);
  } finally {
    client.release();
  }
}

// Self-healing schema: round-3 coupons added columns/table that existing
// Supabase databases don't have until a migration runs. Without them every
// order query fails. Idempotent DDL, once per function instance.
let schemaReady = null;
function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code TEXT`);
      await query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0`);
      await query(`CREATE TABLE IF NOT EXISTS coupons (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code TEXT NOT NULL,
        type TEXT NOT NULL,
        value DOUBLE PRECISION NOT NULL,
        min_order_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
        usage_limit INTEGER,
        usage_count INTEGER NOT NULL DEFAULT 0,
        expires_at TIMESTAMPTZ,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (user_id, code)
      )`);
    })().catch((e) => { schemaReady = null; console.error('ensureSchema failed', e.message); });
  }
  return schemaReady;
}

function requireJwtSecret() {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET not configured');
  return process.env.JWT_SECRET;
}
function hashApiKey(k) {
  return 'sha256:' + crypto.createHash('sha256').update(k, 'utf8').digest('hex');
}

// Helper: generate JWT
function generateToken(user) {
  return jwt.sign(
    { userId: user.id, email: user.email },
    requireJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

// Helper: verify JWT
function verifyToken(token) {
  return jwt.verify(token, requireJwtSecret());
}

// Health check
app.get('/health', async (req, res) => {
  try {
    await query('SELECT 1');
    res.json({ success: true, data: { status: 'ok', db: 'connected' } });
  } catch (error) {
    res.json({ success: true, data: { status: 'ok', db: 'error', message: error.message } });
  }
});

// Auth - Register
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({ success: false, message: 'يرجى ملء جميع الحقول' });
    }

    // Check existing email
    const existingEmail = await query('SELECT id FROM users WHERE email = $1', [email]);
    if (existingEmail.rows.length > 0) {
      return res.status(409).json({ success: false, message: 'البريد الإلكتروني مستخدم بالفعل' });
    }

    // Check existing username
    const existingUsername = await query('SELECT id FROM users WHERE username = $1', [username]);
    if (existingUsername.rows.length > 0) {
      return res.status(409).json({ success: false, message: 'اسم المستخدم مستخدم بالفعل' });
    }

    // Create user
    const passwordHash = await bcrypt.hash(password, 12);
    const apiKey = hashApiKey(`sm_${crypto.randomBytes(32).toString('hex')}`);

    const result = await query(
      'INSERT INTO users (username, email, password_hash, api_key) VALUES ($1, $2, $3, $4) RETURNING id, username, email',
      [username, email, passwordHash, apiKey]
    );

    const user = result.rows[0];

    // Seed 69 wilayas delivery rates
    const wilayas = [
      { code: '01', name: 'أدرار' }, { code: '02', name: 'الشلف' }, { code: '03', name: 'الأغواط' },
      { code: '04', name: 'أم البواقي' }, { code: '05', name: 'باتنة' }, { code: '06', name: 'بجاية' },
      { code: '07', name: 'بسكرة' }, { code: '08', name: 'بشار' }, { code: '09', name: 'البليدة' },
      { code: '10', name: 'البويرة' }, { code: '11', name: 'تمنراست' }, { code: '12', name: 'تبسة' },
      { code: '13', name: 'تلمسان' }, { code: '14', name: 'تيارت' }, { code: '15', name: 'تيزي وزو' },
      { code: '16', name: 'الجزائر' }, { code: '17', name: 'الجلفة' }, { code: '18', name: 'جيجل' },
      { code: '19', name: 'سطيف' }, { code: '20', name: 'سعيدة' }, { code: '21', name: 'سكيكدة' },
      { code: '22', name: 'سيدي بلعباس' }, { code: '23', name: 'عنابة' }, { code: '24', name: 'قالمة' },
      { code: '25', name: 'قسنطينة' }, { code: '26', name: 'المدية' }, { code: '27', name: 'مستغانم' },
      { code: '28', name: 'المسيلة' }, { code: '29', name: 'معسكر' }, { code: '30', name: 'ورقلة' },
      { code: '31', name: 'وهران' }, { code: '32', name: 'البيض' }, { code: '33', name: 'إليزي' },
      { code: '34', name: 'برج بوعريريج' }, { code: '35', name: 'بومرداس' }, { code: '36', name: 'الطارف' },
      { code: '37', name: 'تندوف' }, { code: '38', name: 'تسمسيلت' }, { code: '39', name: 'الوادي' },
      { code: '40', name: 'خنشلة' }, { code: '41', name: 'سوق أهراس' }, { code: '42', name: 'تيبازة' },
      { code: '43', name: 'ميلة' }, { code: '44', name: 'عين الدفلى' }, { code: '45', name: 'النعامة' },
      { code: '46', name: 'عين تموشنت' }, { code: '47', name: 'غرداية' }, { code: '48', name: 'غليزان' },
      { code: '49', name: 'تيميمون' }, { code: '50', name: 'برج باجي مختار' }, { code: '51', name: 'أولاد جلال' },
      { code: '52', name: 'بني عباس' }, { code: '53', name: 'إن صالح' }, { code: '54', name: 'إن قزام' },
      { code: '55', name: 'تقرت' }, { code: '56', name: 'جانيت' }, { code: '57', name: 'المغير' },
      { code: '58', name: 'المنيعة' }, { code: '59', name: 'أفلو' }, { code: '60', name: 'بريكة' },
      { code: '61', name: 'القنطرة' }, { code: '62', name: 'بئر العاتر' }, { code: '63', name: 'العريشة' },
      { code: '64', name: 'قصر الشلالة' }, { code: '65', name: 'عين وسارة' }, { code: '66', name: 'مسعد' },
      { code: '67', name: 'قصر البخاري' }, { code: '68', name: 'بوسعادة' }, { code: '69', name: 'الأبيض سيدي الشيخ' }
    ];

    for (const w of wilayas) {
      await query(
        'INSERT INTO delivery_rates (user_id, wilaya_code, wilaya_name, home_delivery_price, desk_delivery_price, created_at, updated_at) VALUES ($1, $2, $3, 500, 350, NOW(), NOW()) ON CONFLICT (user_id, wilaya_code) DO NOTHING',
        [user.id, w.code, w.name]
      );
    }

    const token = generateToken(user);

    res.status(201).json({ success: true, data: { user, token }, message: 'تم إنشاء الحساب بنجاح' });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Auth - Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'يرجى إدخال البريد وكلمة المرور' });
    }

    const result = await query('SELECT * FROM users WHERE email = $1', [email]);
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة' });
    }

    const user = result.rows[0];
    const passwordMatch = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatch) {
      return res.status(401).json({ success: false, message: 'البريد الإلكتروني أو كلمة المرور غير صحيحة' });
    }

    const token = generateToken({ id: user.id, email: user.email });

    res.json({
      success: true,
      data: {
        user: { id: user.id, username: user.username, email: user.email },
        token
      },
      message: 'تم تسجيل الدخول بنجاح'
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Auth - Get Me
app.get('/api/auth/me', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    const result = await query('SELECT id, username, email FROM users WHERE id = $1', [decoded.userId]);
    if (result.rows.length === 0) return res.status(401).json({ success: false, message: 'User not found' });

    res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    res.status(401).json({ success: false, message: 'Invalid token' });
  }
});

// Dashboard
app.get('/api/dashboard', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    const uid = decoded.userId;

    const [products, orders, revenue, pending, recent] = await Promise.all([
      query('SELECT COUNT(*) as count FROM products WHERE user_id = $1', [uid]),
      query('SELECT COUNT(*) as count FROM orders WHERE user_id = $1', [uid]),
      query('SELECT COALESCE(SUM(total_amount), 0) as total FROM orders WHERE user_id = $1', [uid]),
      query("SELECT COUNT(*) as count FROM orders WHERE user_id = $1 AND status = 'pending'", [uid]),
      query('SELECT o.*, p.name as product_name FROM orders o LEFT JOIN products p ON o.product_id = p.id WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 5', [uid])
    ]);

    res.json({
      success: true,
      data: {
        totalProducts: parseInt(products.rows[0].count),
        totalOrders: parseInt(orders.rows[0].count),
        totalRevenue: parseFloat(revenue.rows[0].total),
        pendingOrders: parseInt(pending.rows[0].count),
        recentOrders: recent.rows
      }
    });
  } catch (error) {
    console.error('Dashboard error:', error);
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Products - List
app.get('/api/products', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    const result = await query('SELECT * FROM products WHERE user_id = $1 ORDER BY created_at DESC', [decoded.userId]);
    res.json({ success: true, data: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Products - Create
app.post('/api/products', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    const { name, description, costPrice, sellingPrice, stockQuantity, barcode, category } = req.body;

    const result = await query(
      'INSERT INTO products (user_id, name, description, cost_price, selling_price, stock_quantity, barcode, category, is_out_of_stock, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW()) RETURNING *',
      [decoded.userId, name, description || null, costPrice, sellingPrice, stockQuantity || 0, barcode || null, category || null, (stockQuantity || 0) === 0]
    );

    res.status(201).json({ success: true, data: result.rows[0], message: 'تم إضافة المنتج بنجاح' });
  } catch (error) {
    console.error('Product create error:', error);
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Products - Update
app.patch('/api/products/:id', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    const { name, description, costPrice, sellingPrice, stockQuantity } = req.body;

    const result = await query(
      'UPDATE products SET name = COALESCE($1, name), description = COALESCE($2, description), cost_price = COALESCE($3, cost_price), selling_price = COALESCE($4, selling_price), stock_quantity = COALESCE($5, stock_quantity), updated_at = NOW() WHERE id = $6 AND user_id = $7 RETURNING *',
      [name, description, costPrice, sellingPrice, stockQuantity, parseInt(req.params.id), decoded.userId]
    );

    res.json({ success: true, data: result.rows[0], message: 'تم تحديث المنتج' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Products - Delete
app.delete('/api/products/:id', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    await query('DELETE FROM products WHERE id = $1 AND user_id = $2', [parseInt(req.params.id), decoded.userId]);
    res.json({ success: true, message: 'تم حذف المنتج' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Orders - List
app.get('/api/orders', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    const result = await query(
      'SELECT o.*, p.name as product_name FROM orders o LEFT JOIN products p ON o.product_id = p.id WHERE o.user_id = $1 ORDER BY o.created_at DESC',
      [decoded.userId]
    );
    res.json({ success: true, data: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Orders - Update Status
// NOTE: unlike the Express backend this handler still does not restore /
// re-deduct product stock on cancel/reactivate (pre-existing partial
// parity). It does keep coupon usage_count in sync, transactionally.
app.patch('/api/orders/:id/status', async (req, res) => {
  const client = await pool.connect();
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    const { status } = req.body;
    const orderId = parseInt(req.params.id);

    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT status, coupon_code FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [orderId, decoded.userId]
    );
    const order = existing.rows[0];

    if (order && order.coupon_code && status === 'cancelled' && order.status !== 'cancelled') {
      // Give the coupon use back (floored at 0).
      await client.query(
        'UPDATE coupons SET usage_count = usage_count - 1, updated_at = NOW() WHERE user_id = $1 AND code = $2 AND usage_count > 0',
        [decoded.userId, order.coupon_code]
      );
    }
    if (order && order.coupon_code && order.status === 'cancelled' && status !== 'cancelled') {
      // Re-claim the use with the same conditional check as order creation.
      const claimed = await client.query(
        `UPDATE coupons SET usage_count = usage_count + 1, updated_at = NOW()
         WHERE user_id = $1 AND code = $2 AND is_active = true
           AND (expires_at IS NULL OR expires_at > NOW())
           AND (usage_limit IS NULL OR usage_count < usage_limit)`,
        [decoded.userId, order.coupon_code]
      );
      if (claimed.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(422).json({
          success: false,
          message: 'Coupon is no longer available (inactive, expired, or usage limit reached).',
          code: 'COUPON_EXHAUSTED'
        });
      }
    }

    await client.query('UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3',
      [status, orderId, decoded.userId]);
    await client.query('COMMIT');
    res.json({ success: true, message: 'تم تحديث حالة الطلب' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  } finally {
    client.release();
  }
});

// Delivery - List
app.get('/api/delivery', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    const result = await query('SELECT * FROM delivery_rates WHERE user_id = $1 ORDER BY wilaya_code ASC', [decoded.userId]);
    res.json({ success: true, data: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Delivery - Update
app.patch('/api/delivery/:id', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    const { homeDeliveryPrice, deskDeliveryPrice } = req.body;
    await query('UPDATE delivery_rates SET home_delivery_price = COALESCE($1, home_delivery_price), desk_delivery_price = COALESCE($2, desk_delivery_price), updated_at = NOW() WHERE id = $3 AND user_id = $4',
      [homeDeliveryPrice, deskDeliveryPrice, parseInt(req.params.id), decoded.userId]);
    res.json({ success: true, message: 'تم تحديث سعر التوصيل' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Settings - Get API Key
app.get('/api/settings', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });

    const decoded = verifyToken(token);
    const result = await query('SELECT id, email, username, created_at FROM users WHERE id = $1', [decoded.userId]);
    // API key is stored hashed and never returned here.
    res.json({ success: true, data: { ...result.rows[0], hasApiKey: true } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Settings - Regenerate API Key (plaintext shown once)
app.post('/api/settings/regenerate-api-key', async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ success: false, message: 'No token' });
    const decoded = verifyToken(token);
    const apiKey = `sm_${crypto.randomBytes(32).toString('hex')}`;
    await query('UPDATE users SET api_key = $1 WHERE id = $2', [hashApiKey(apiKey), decoded.userId]);
    res.json({ success: true, data: { apiKey }, message: 'API key regenerated. The old key is now invalid.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'خطأ في الخادم' });
  }
});

// ---------------------------------------------------------------------------
// Coupons + public storefront (mirror of the Express backend contract).
// Responses here use camelCase field names to match the backend API, unlike
// the older raw-row endpoints above.
// ---------------------------------------------------------------------------

function authUserId(req) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return null;
  try {
    return verifyToken(token).userId;
  } catch {
    return null;
  }
}

function mapCoupon(row) {
  return {
    id: row.id,
    userId: row.user_id,
    code: row.code,
    type: row.type,
    value: row.value,
    minOrderAmount: row.min_order_amount,
    usageLimit: row.usage_limit,
    usageCount: row.usage_count,
    expiresAt: row.expires_at,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const COUPON_CODE_PATTERN = /^[A-Za-z0-9_-]+$/;
function normalizeCouponCode(code) {
  return String(code).trim().toUpperCase();
}
function roundMoney(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}
function calculateDiscount(coupon, subtotal) {
  if (!Number.isFinite(subtotal) || subtotal <= 0) return 0;
  const raw = coupon.type === 'percent' ? (subtotal * coupon.value) / 100
    : coupon.type === 'fixed' ? coupon.value : 0;
  return roundMoney(Math.min(Math.max(raw, 0), subtotal));
}
// row: coupons table row or null. Returns { valid, discountAmount, message, code? }
function evaluateCouponRow(row, subtotal) {
  const reject = (code, message) => ({ valid: false, discountAmount: 0, message, code });
  if (!row) return reject('COUPON_NOT_FOUND', 'Coupon code not found.');
  if (row.type !== 'percent' && row.type !== 'fixed') return reject('COUPON_INVALID', 'Coupon is not valid.');
  if (!row.is_active) return reject('COUPON_INACTIVE', 'Coupon is not active.');
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    return reject('COUPON_EXPIRED', 'Coupon has expired.');
  }
  if (row.usage_limit !== null && row.usage_count >= row.usage_limit) {
    return reject('COUPON_EXHAUSTED', 'Coupon usage limit has been reached.');
  }
  if (!Number.isFinite(subtotal) || subtotal < 0) return reject('COUPON_INVALID', 'Invalid order amount.');
  if (subtotal < row.min_order_amount) {
    return reject('COUPON_MIN_ORDER_NOT_MET', `Coupon requires a minimum order amount of ${row.min_order_amount}.`);
  }
  return {
    valid: true,
    discountAmount: calculateDiscount({ type: row.type, value: row.value }, subtotal),
    message: 'Coupon applied successfully.'
  };
}

async function validateCouponForUser(userId, code, subtotal) {
  const result = await query(
    'SELECT * FROM coupons WHERE user_id = $1 AND code = $2',
    [userId, normalizeCouponCode(code)]
  );
  return evaluateCouponRow(result.rows[0] || null, subtotal);
}

// Validate coupon create/update input. `existing` (mapped coupon) is set on
// PATCH so the percent/fixed value rule is checked against merged values.
// Returns { error } or { fields } with only the provided fields, camelCase.
function validateCouponFields(body, existing) {
  const fields = {};
  const isCreate = !existing;
  const has = (k) => body[k] !== undefined;

  if (isCreate && (!has('code') || !has('type') || !has('value'))) {
    return { error: 'code, type and value are required' };
  }
  if (has('code')) {
    if (typeof body.code !== 'string' || body.code.trim().length < 3 || body.code.trim().length > 32 || !COUPON_CODE_PATTERN.test(body.code.trim())) {
      return { error: 'Coupon code must be 3-32 characters: letters, numbers, hyphens, underscores' };
    }
    fields.code = normalizeCouponCode(body.code);
  }
  if (has('type')) {
    if (body.type !== 'percent' && body.type !== 'fixed') return { error: 'Coupon type must be either "percent" or "fixed"' };
    fields.type = body.type;
  }
  if (has('value')) {
    if (typeof body.value !== 'number' || !Number.isFinite(body.value) || body.value <= 0 || body.value > 100000000) {
      return { error: 'Coupon value must be a number greater than 0' };
    }
    fields.value = body.value;
  }
  const mergedType = fields.type !== undefined ? fields.type : existing && existing.type;
  const mergedValue = fields.value !== undefined ? fields.value : existing && existing.value;
  if (mergedType === 'percent' && !(mergedValue >= 1 && mergedValue <= 100)) {
    return { error: 'Percent coupon value must be between 1 and 100' };
  }
  if (has('minOrderAmount')) {
    if (typeof body.minOrderAmount !== 'number' || !Number.isFinite(body.minOrderAmount) || body.minOrderAmount < 0) {
      return { error: 'Minimum order amount cannot be negative' };
    }
    fields.minOrderAmount = body.minOrderAmount;
  }
  if (has('usageLimit')) {
    if (body.usageLimit !== null && (!Number.isInteger(body.usageLimit) || body.usageLimit < 1)) {
      return { error: 'Usage limit must be a positive integer or null' };
    }
    fields.usageLimit = body.usageLimit;
  }
  if (has('expiresAt')) {
    if (body.expiresAt !== null && (typeof body.expiresAt !== 'string' || Number.isNaN(Date.parse(body.expiresAt)))) {
      return { error: 'expiresAt must be a valid ISO date-time or null' };
    }
    fields.expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
  }
  if (has('isActive')) {
    if (typeof body.isActive !== 'boolean') return { error: 'isActive must be a boolean' };
    fields.isActive = body.isActive;
  }
  return { fields };
}

// Coupons - List
app.get('/api/coupons', async (req, res) => {
  try {
    const uid = authUserId(req);
    if (!uid) return res.status(401).json({ success: false, message: 'No token' });
    const result = await query('SELECT * FROM coupons WHERE user_id = $1 ORDER BY created_at DESC', [uid]);
    res.json({ success: true, data: result.rows.map(mapCoupon) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Coupons - Create
app.post('/api/coupons', async (req, res) => {
  try {
    const uid = authUserId(req);
    if (!uid) return res.status(401).json({ success: false, message: 'No token' });
    const { error, fields } = validateCouponFields(req.body || {}, null);
    if (error) return res.status(422).json({ success: false, message: `Validation error: ${error}`, code: 'VALIDATION_ERROR' });

    const duplicate = await query('SELECT id FROM coupons WHERE user_id = $1 AND code = $2', [uid, fields.code]);
    if (duplicate.rows.length > 0) {
      return res.status(409).json({ success: false, message: 'A coupon with this code already exists.', code: 'COUPON_CODE_EXISTS' });
    }
    const result = await query(
      `INSERT INTO coupons (user_id, code, type, value, min_order_amount, usage_limit, expires_at, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW()) RETURNING *`,
      [uid, fields.code, fields.type, fields.value,
       fields.minOrderAmount !== undefined ? fields.minOrderAmount : 0,
       fields.usageLimit !== undefined ? fields.usageLimit : null,
       fields.expiresAt !== undefined ? fields.expiresAt : null,
       fields.isActive !== undefined ? fields.isActive : true]
    );
    res.status(201).json({ success: true, data: mapCoupon(result.rows[0]), message: 'Coupon created successfully.' });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: 'A coupon with this code already exists.', code: 'COUPON_CODE_EXISTS' });
    }
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Coupons - Validate (admin)
app.post('/api/coupons/validate', async (req, res) => {
  try {
    const uid = authUserId(req);
    if (!uid) return res.status(401).json({ success: false, message: 'No token' });
    const { code, subtotal } = req.body || {};
    if (typeof code !== 'string' || !code.trim() || code.trim().length > 32 || !COUPON_CODE_PATTERN.test(code.trim()) || typeof subtotal !== 'number' || !Number.isFinite(subtotal) || subtotal < 0) {
      return res.status(422).json({ success: false, message: 'Validation error: code and a non-negative subtotal are required', code: 'VALIDATION_ERROR' });
    }
    const result = await validateCouponForUser(uid, code, subtotal);
    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Coupons - Update
app.patch('/api/coupons/:id', async (req, res) => {
  try {
    const uid = authUserId(req);
    if (!uid) return res.status(401).json({ success: false, message: 'No token' });
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid coupon ID.', code: 'INVALID_ID' });

    const existingResult = await query('SELECT * FROM coupons WHERE id = $1 AND user_id = $2', [id, uid]);
    if (existingResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Coupon not found.', code: 'NOT_FOUND' });
    }
    const existing = mapCoupon(existingResult.rows[0]);
    const { error, fields } = validateCouponFields(req.body || {}, existing);
    if (error) return res.status(422).json({ success: false, message: `Validation error: ${error}`, code: 'VALIDATION_ERROR' });

    if (fields.code !== undefined && fields.code !== existing.code) {
      const duplicate = await query('SELECT id FROM coupons WHERE user_id = $1 AND code = $2', [uid, fields.code]);
      if (duplicate.rows.length > 0) {
        return res.status(409).json({ success: false, message: 'A coupon with this code already exists.', code: 'COUPON_CODE_EXISTS' });
      }
    }

    const columnMap = {
      code: 'code', type: 'type', value: 'value', minOrderAmount: 'min_order_amount',
      usageLimit: 'usage_limit', expiresAt: 'expires_at', isActive: 'is_active'
    };
    const sets = [];
    const params = [];
    for (const [key, column] of Object.entries(columnMap)) {
      if (fields[key] !== undefined) {
        params.push(fields[key]);
        sets.push(`${column} = $${params.length}`);
      }
    }
    if (sets.length === 0) return res.json({ success: true, data: existing, message: 'Coupon updated successfully.' });
    params.push(id, uid);
    const result = await query(
      `UPDATE coupons SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length - 1} AND user_id = $${params.length} RETURNING *`,
      params
    );
    res.json({ success: true, data: mapCoupon(result.rows[0]), message: 'Coupon updated successfully.' });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: 'A coupon with this code already exists.', code: 'COUPON_CODE_EXISTS' });
    }
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Coupons - Delete
app.delete('/api/coupons/:id', async (req, res) => {
  try {
    const uid = authUserId(req);
    if (!uid) return res.status(401).json({ success: false, message: 'No token' });
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: 'Invalid coupon ID.', code: 'INVALID_ID' });
    const result = await query('DELETE FROM coupons WHERE id = $1 AND user_id = $2', [id, uid]);
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Coupon not found.', code: 'NOT_FOUND' });
    }
    res.json({ success: true, data: null, message: 'Coupon deleted successfully.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Public storefront rate limit: in-memory per IP (best effort on serverless —
// each warm instance counts separately). 30 POSTs / 15 min, mirroring the
// Express backend's publicPostLimiter.
const publicPostHits = new Map();
function publicPostLimiter(req, res, next) {
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'unknown';
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  let entry = publicPostHits.get(ip);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs };
    publicPostHits.set(ip, entry);
  }
  entry.count += 1;
  if (entry.count > 30) {
    return res.status(429).json({ success: false, message: 'Too many requests, please try again later.', code: 'RATE_LIMIT_EXCEEDED' });
  }
  next();
}

async function resolveStore(username) {
  const result = await query(
    'SELECT id, username FROM users WHERE lower(username) = lower($1)',
    [username]
  );
  return result.rows[0] || null;
}

// Public storefront - store page (public-safe fields only: never
// cost_price, email, api_key or password_hash)
app.get('/api/public/store/:username', async (req, res) => {
  try {
    const store = await resolveStore(req.params.username);
    if (!store) return res.status(404).json({ success: false, message: 'Store not found.', code: 'STORE_NOT_FOUND' });

    const [products, deliveryRates] = await Promise.all([
      query(
        `SELECT id, name, description, category, image_url, selling_price, stock_quantity, is_out_of_stock
         FROM products WHERE user_id = $1 ORDER BY created_at DESC`,
        [store.id]
      ),
      query(
        `SELECT wilaya_code, wilaya_name, home_delivery_price, desk_delivery_price
         FROM delivery_rates WHERE user_id = $1 ORDER BY wilaya_code ASC`,
        [store.id]
      )
    ]);

    res.json({
      success: true,
      data: {
        store: { username: store.username },
        products: products.rows.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          category: p.category,
          imageUrl: p.image_url,
          sellingPrice: p.selling_price,
          stockQuantity: p.stock_quantity,
          isOutOfStock: p.is_out_of_stock
        })),
        deliveryRates: deliveryRates.rows.map((r) => ({
          wilayaCode: r.wilaya_code,
          wilayaName: r.wilaya_name,
          homeDeliveryPrice: r.home_delivery_price,
          deskDeliveryPrice: r.desk_delivery_price
        }))
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Public storefront - validate coupon
app.post('/api/public/store/:username/coupons/validate', publicPostLimiter, async (req, res) => {
  try {
    const store = await resolveStore(req.params.username);
    if (!store) return res.status(404).json({ success: false, message: 'Store not found.', code: 'STORE_NOT_FOUND' });
    const { code, subtotal } = req.body || {};
    if (typeof code !== 'string' || !code.trim() || code.trim().length > 32 || !COUPON_CODE_PATTERN.test(code.trim()) || typeof subtotal !== 'number' || !Number.isFinite(subtotal) || subtotal < 0) {
      return res.status(422).json({ success: false, message: 'Validation error: code and a non-negative subtotal are required', code: 'VALIDATION_ERROR' });
    }
    const result = await validateCouponForUser(store.id, code, subtotal);
    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  }
});

// Public storefront - place order (prices/discount computed server-side)
app.post('/api/public/store/:username/orders', publicPostLimiter, async (req, res) => {
  const client = await pool.connect();
  try {
    const store = await resolveStore(req.params.username);
    if (!store) return res.status(404).json({ success: false, message: 'Store not found.', code: 'STORE_NOT_FOUND' });

    const body = req.body || {};
    const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
    const customerPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
    const wilayaCode = typeof body.wilayaCode === 'string' ? body.wilayaCode.trim() : '';
    const address = typeof body.address === 'string' ? body.address.trim() : '';
    const { productId, quantity, deliveryType } = body;
    const couponCode = typeof body.couponCode === 'string' && body.couponCode.trim()
      ? normalizeCouponCode(body.couponCode) : null;

    const invalid = (message) => res.status(422).json({ success: false, message: `Validation error: ${message}`, code: 'VALIDATION_ERROR' });
    if (!customerName || customerName.length > 200) return invalid('customerName is required');
    if (!/^[+0-9][0-9\s-]*$/.test(customerPhone) || customerPhone.length < 9 || customerPhone.length > 20) return invalid('customerPhone is invalid');
    if (!wilayaCode || wilayaCode.length > 3) return invalid('wilayaCode is required');
    if (address.length < 5 || address.length > 500) return invalid('address must be at least 5 characters');
    if (!Number.isInteger(productId) || productId < 1) return invalid('productId must be a positive integer');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) return invalid('quantity must be at least 1');
    if (deliveryType !== 'home' && deliveryType !== 'desk') return invalid('deliveryType must be either "home" or "desk"');
    if (couponCode && (couponCode.length > 32 || !COUPON_CODE_PATTERN.test(couponCode))) return invalid('couponCode is invalid');

    await client.query('BEGIN');
    const fail = async (status, message, code) => {
      await client.query('ROLLBACK');
      return res.status(status).json({ success: false, message, code });
    };

    const productResult = await client.query(
      'SELECT * FROM products WHERE id = $1 AND user_id = $2',
      [productId, store.id]
    );
    const product = productResult.rows[0];
    if (!product) return fail(404, 'Product not found.', 'PRODUCT_NOT_FOUND');
    if (product.is_out_of_stock || product.stock_quantity < quantity) {
      return fail(422, `Insufficient stock. Available: ${product.stock_quantity}, Requested: ${quantity}.`, 'INSUFFICIENT_STOCK');
    }

    const rateResult = await client.query(
      'SELECT * FROM delivery_rates WHERE user_id = $1 AND wilaya_code = $2',
      [store.id, wilayaCode]
    );
    const deliveryRate = rateResult.rows[0];
    if (!deliveryRate) return fail(404, `Delivery rate not found for wilaya code: ${wilayaCode}.`, 'DELIVERY_RATE_NOT_FOUND');

    const unitPrice = Number(product.selling_price);
    const deliveryFee = deliveryType === 'home'
      ? Number(deliveryRate.home_delivery_price)
      : Number(deliveryRate.desk_delivery_price);
    const subtotal = roundMoney(unitPrice * quantity);

    let appliedCouponCode = null;
    let discountAmount = 0;
    if (couponCode) {
      const couponResult = await client.query(
        'SELECT * FROM coupons WHERE user_id = $1 AND code = $2',
        [store.id, couponCode]
      );
      const evaluation = evaluateCouponRow(couponResult.rows[0] || null, subtotal);
      if (!evaluation.valid) return fail(422, evaluation.message, evaluation.code || 'COUPON_INVALID');
      // Atomic conditional claim: last-use races match 0 rows for the loser.
      const claimed = await client.query(
        `UPDATE coupons SET usage_count = usage_count + 1, updated_at = NOW()
         WHERE id = $1 AND user_id = $2 AND is_active = true
           AND (expires_at IS NULL OR expires_at > NOW())
           AND (usage_limit IS NULL OR usage_count < usage_limit)`,
        [couponResult.rows[0].id, store.id]
      );
      if (claimed.rowCount === 0) {
        return fail(422, 'Coupon is no longer available (inactive, expired, or usage limit reached).', 'COUPON_EXHAUSTED');
      }
      appliedCouponCode = couponCode;
      discountAmount = evaluation.discountAmount;
    }

    const totalAmount = roundMoney(subtotal - discountAmount + deliveryFee);

    const deducted = await client.query(
      'UPDATE products SET stock_quantity = stock_quantity - $1, updated_at = NOW() WHERE id = $2 AND stock_quantity >= $1 RETURNING stock_quantity',
      [quantity, product.id]
    );
    if (deducted.rowCount === 0) return fail(422, 'Insufficient stock for this order.', 'INSUFFICIENT_STOCK');
    await client.query(
      'UPDATE products SET is_out_of_stock = $1 WHERE id = $2',
      [deducted.rows[0].stock_quantity === 0, product.id]
    );

    const orderResult = await client.query(
      `INSERT INTO orders (user_id, customer_name, customer_phone, wilaya_code, wilaya_name, address,
         product_id, quantity, product_unit_price, delivery_type, delivery_fee,
         coupon_code, discount_amount, total_amount, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'pending', NOW(), NOW())
       RETURNING id, total_amount, discount_amount, status`,
      [store.id, customerName, customerPhone, wilayaCode, deliveryRate.wilaya_name, address,
       product.id, quantity, unitPrice, deliveryType, deliveryFee,
       appliedCouponCode, discountAmount, totalAmount]
    );
    await client.query('COMMIT');

    const order = orderResult.rows[0];
    res.status(201).json({
      success: true,
      data: {
        orderId: order.id,
        totalAmount: order.total_amount,
        discountAmount: order.discount_amount,
        status: order.status
      },
      message: 'Order created successfully.'
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(500).json({ success: false, message: error.message || 'خطأ في الخادم' });
  } finally {
    client.release();
  }
});

// Catch all
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Not found' });
});

// Error handler (CORS rejections -> clean JSON 403, not an HTML 500)
app.use((err, req, res, next) => {
  if (err && err.message === 'Not allowed by CORS') {
    return res.status(403).json({ success: false, message: 'CORS: Origin not allowed.', code: 'CORS_ERROR' });
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ success: false, message: 'خطأ في الخادم' });
});

// Export handler
module.exports.handler = serverless(app);
