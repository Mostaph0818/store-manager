import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { storefrontApi } from '../api/storefront.api';
import { PublicOrderResult, PublicProduct, PublicStoreData } from '../types';
import {
  Store,
  Search,
  Package,
  ArrowRight,
  Truck,
  Home,
  Building2,
  TicketPercent,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Banknote,
  Minus,
  Plus,
} from 'lucide-react';
import toast from 'react-hot-toast';

const fmt = (value: number | string): string => `${Number(value).toLocaleString()} د.ج`;

// Backend messages are in English; map its error/rejection codes to Arabic.
const COUPON_REJECTION_AR: Record<string, string> = {
  COUPON_NOT_FOUND: 'كود الخصم غير موجود، تحقق منه وحاول مجددًا',
  COUPON_INACTIVE: 'هذا الكوبون غير مفعّل حاليًا',
  COUPON_EXPIRED: 'انتهت صلاحية هذا الكوبون',
  COUPON_EXHAUSTED: 'تم استنفاد عدد مرات استعمال هذا الكوبون',
  COUPON_MIN_ORDER_NOT_MET: 'مبلغ الطلب أقل من الحد الأدنى المطلوب لهذا الكوبون',
  COUPON_INVALID: 'هذا الكوبون غير صالح لهذا الطلب',
};

const ORDER_ERROR_AR: Record<string, string> = {
  ...COUPON_REJECTION_AR,
  PRODUCT_NOT_FOUND: 'هذا المنتج لم يعد متوفرًا',
  INVALID_QUANTITY: 'الكمية المطلوبة غير صالحة',
  INSUFFICIENT_STOCK: 'الكمية المطلوبة أكبر من المخزون المتوفر',
  DELIVERY_RATE_NOT_FOUND: 'التوصيل غير متاح لهذه الولاية حاليًا',
};

const inputClass =
  'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-emerald-500 outline-none text-sm bg-white';
const labelClass = 'block text-xs font-bold text-slate-700 mb-1.5';

const ProductImage: React.FC<{ product: PublicProduct; className: string }> = ({
  product,
  className,
}) => {
  const [failed, setFailed] = useState(false);
  if (!product.imageUrl || failed) {
    return (
      <div className={`${className} bg-emerald-50 flex items-center justify-center`}>
        <Package className="w-12 h-12 text-emerald-300" />
      </div>
    );
  }
  return (
    <img
      src={product.imageUrl}
      alt={product.name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`${className} object-cover`}
    />
  );
};

interface CheckoutForm {
  customerName: string;
  customerPhone: string;
  wilayaCode: string;
  address: string;
  quantity: number;
  deliveryType: 'home' | 'desk';
}

const EMPTY_FORM: CheckoutForm = {
  customerName: '',
  customerPhone: '',
  wilayaCode: '',
  address: '',
  quantity: 1,
  deliveryType: 'home',
};

export const Storefront: React.FC = () => {
  const { username = '' } = useParams<{ username: string }>();
  const [data, setData] = useState<PublicStoreData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');

  const [selected, setSelected] = useState<PublicProduct | null>(null);
  const [form, setForm] = useState<CheckoutForm>(EMPTY_FORM);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [couponMessage, setCouponMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [orderResult, setOrderResult] = useState<PublicOrderResult | null>(null);

  const validateSeq = useRef(0);
  const appliedCodeRef = useRef<string | null>(null);
  appliedCodeRef.current = appliedCoupon?.code ?? null;

  const fetchStore = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const store = await storefrontApi.getStore(username);
      setData(store);
    } catch (err: any) {
      setLoadError(
        err?.status === 404
          ? 'هذا المتجر غير موجود، تحقق من الرابط وحاول مجددًا'
          : err.message || 'تعذر تحميل المتجر، حاول مجددًا بعد لحظات'
      );
    } finally {
      setLoading(false);
    }
  }, [username]);

  useEffect(() => {
    fetchStore();
  }, [fetchStore]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [selected, orderResult]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    data?.products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [data]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.products ?? []).filter((p) => {
      if (category && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category ?? '').toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [data, search, category]);

  const subtotal = selected ? Number(selected.sellingPrice) * form.quantity : 0;
  const selectedRate = data?.deliveryRates.find((r) => r.wilayaCode === form.wilayaCode);
  const deliveryFee = selectedRate
    ? Number(
        form.deliveryType === 'home'
          ? selectedRate.homeDeliveryPrice
          : selectedRate.deskDeliveryPrice
      )
    : 0;
  const discount = Math.min(appliedCoupon?.discountAmount ?? 0, subtotal);
  const total = Math.max(0, subtotal - discount) + deliveryFee;

  const runValidateCoupon = useCallback(
    async (code: string, subtotalValue: number, silent = false): Promise<boolean> => {
      const seq = ++validateSeq.current;
      try {
        if (!silent) setValidatingCoupon(true);
        const result = await storefrontApi.validateCoupon(username, code, subtotalValue);
        if (seq !== validateSeq.current) return false;
        if (result.valid && Number(result.discountAmount) > 0) {
          setAppliedCoupon({ code, discountAmount: Number(result.discountAmount) });
          setCouponMessage({
            ok: true,
            text: `تم تطبيق الكوبون بنجاح، خصم ${fmt(result.discountAmount)}`,
          });
          return true;
        }
        setAppliedCoupon(null);
        setCouponMessage({
          ok: false,
          text:
            (result.code && COUPON_REJECTION_AR[result.code]) ||
            'هذا الكوبون غير صالح لهذا الطلب',
        });
        return false;
      } catch (err: any) {
        if (seq !== validateSeq.current) return false;
        setAppliedCoupon(null);
        setCouponMessage({
          ok: false,
          text: err?.isNetworkError
            ? err.message
            : (err?.code && COUPON_REJECTION_AR[err.code]) ||
              'تعذر التحقق من الكوبون، تحقق من الكود وحاول مجددًا',
        });
        return false;
      } finally {
        if (!silent && seq === validateSeq.current) setValidatingCoupon(false);
      }
    },
    [username]
  );

  // Re-validate an applied coupon whenever the subtotal changes (quantity),
  // so the displayed discount always matches what the server will charge.
  const prevSubtotalRef = useRef(subtotal);
  useEffect(() => {
    const prev = prevSubtotalRef.current;
    prevSubtotalRef.current = subtotal;
    const code = appliedCodeRef.current;
    if (code && prev !== subtotal && subtotal > 0) {
      runValidateCoupon(code, subtotal, true);
    }
  }, [subtotal, runValidateCoupon]);

  const openCheckout = (product: PublicProduct) => {
    setSelected(product);
    setForm(EMPTY_FORM);
    setCouponInput('');
    setAppliedCoupon(null);
    setCouponMessage(null);
    setSubmitError(null);
  };

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setCouponMessage({ ok: false, text: 'أدخل كود الكوبون أولًا' });
      return;
    }
    await runValidateCoupon(code, subtotal);
  };

  const handleRemoveCoupon = () => {
    validateSeq.current += 1;
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponMessage(null);
  };

  const setQuantity = (quantity: number) => {
    const max = selected && selected.stockQuantity > 0 ? selected.stockQuantity : 99;
    const clamped = Math.min(Math.max(1, quantity || 1), max);
    setForm((prev) => ({ ...prev, quantity: clamped }));
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const customerName = form.customerName.trim();
    const customerPhone = form.customerPhone.trim();
    const address = form.address.trim();

    if (!customerName) {
      toast.error('يرجى إدخال الاسم الكامل');
      return;
    }
    if (!/^[+\d][\d\s-]{8,14}$/.test(customerPhone)) {
      toast.error('يرجى إدخال رقم هاتف صحيح');
      return;
    }
    if (!form.wilayaCode) {
      toast.error('يرجى اختيار الولاية');
      return;
    }
    if (!address) {
      toast.error('يرجى إدخال العنوان');
      return;
    }

    try {
      setSubmitting(true);
      setSubmitError(null);
      const result = await storefrontApi.createOrder(username, {
        customerName,
        customerPhone,
        wilayaCode: form.wilayaCode,
        address,
        productId: selected.id,
        quantity: form.quantity,
        deliveryType: form.deliveryType,
        ...(appliedCoupon ? { couponCode: appliedCoupon.code } : {}),
      });
      setOrderResult(result);
    } catch (err: any) {
      const message = err?.isNetworkError
        ? err.message
        : (err?.code && ORDER_ERROR_AR[err.code]) ||
          'تعذر إرسال الطلب، تحقق من المعلومات وحاول مجددًا بعد لحظات';
      setSubmitError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const resetToGrid = () => {
    setOrderResult(null);
    setSelected(null);
    setForm(EMPTY_FORM);
    setCouponInput('');
    setAppliedCoupon(null);
    setCouponMessage(null);
    setSubmitError(null);
  };

  const storeName = data?.store.username || username;

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Store header */}
      <header className="bg-gradient-to-l from-emerald-700 to-teal-600 text-white">
        <div className="max-w-6xl mx-auto px-4 py-8 sm:py-10">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center flex-shrink-0">
              <Store className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-black truncate" dir="auto">
                {storeName}
              </h1>
              <p className="text-sm text-emerald-50/90">مرحبًا بك في متجرنا، اختر منتجك واطلب الآن</p>
            </div>
          </div>
          <div className="mt-4 inline-flex items-center gap-2 bg-white/15 rounded-full px-3.5 py-1.5 text-xs font-bold">
            <Banknote className="w-4 h-4" />
            الدفع عند الاستلام — توصيل لجميع الولايات
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 sm:py-8">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3">
            <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm font-medium text-slate-500">جاري تحميل المنتجات...</p>
          </div>
        ) : loadError ? (
          <div className="text-center py-20 space-y-3">
            <AlertTriangle className="w-12 h-12 mx-auto text-rose-400" />
            <p className="text-base font-bold text-slate-700">{loadError}</p>
            <button
              onClick={fetchStore}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              إعادة المحاولة
            </button>
          </div>
        ) : orderResult ? (
          /* Success screen */
          <div className="max-w-lg mx-auto bg-white rounded-3xl border border-slate-100 shadow-sm p-8 text-center space-y-4">
            <CheckCircle2 className="w-16 h-16 mx-auto text-emerald-500" />
            <h2 className="text-xl font-black text-slate-800">تم استلام طلبك بنجاح!</h2>
            <p className="text-sm text-slate-500">
              شكرًا لطلبك من {storeName}. سنتصل بك قريبًا لتأكيد الطلب، والدفع يكون عند الاستلام.
            </p>
            <div className="bg-slate-50 rounded-2xl border border-slate-100 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">رقم الطلب:</span>
                <span className="font-mono font-bold text-slate-800">#{orderResult.orderId}</span>
              </div>
              {Number(orderResult.discountAmount ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">خصم الكوبون:</span>
                  <span className="font-mono font-bold text-emerald-700">
                    -{fmt(orderResult.discountAmount ?? 0)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200/80 pt-2">
                <span className="font-bold text-slate-800">المجموع عند الاستلام:</span>
                <span className="font-mono font-black text-emerald-600">
                  {fmt(orderResult.totalAmount)}
                </span>
              </div>
            </div>
            <button
              onClick={resetToGrid}
              className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-colors"
            >
              متابعة التسوق
            </button>
          </div>
        ) : selected ? (
          /* Checkout */
          <div className="max-w-2xl mx-auto space-y-5">
            <button
              onClick={() => setSelected(null)}
              className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900 transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
              العودة إلى المنتجات
            </button>

            <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 sm:p-6 flex gap-4">
              <ProductImage
                key={selected.id}
                product={selected}
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl flex-shrink-0"
              />
              <div className="min-w-0">
                {selected.category && (
                  <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold mb-1.5">
                    {selected.category}
                  </span>
                )}
                <h2 className="font-black text-slate-800 text-lg leading-snug">{selected.name}</h2>
                {selected.description && (
                  <p className="text-sm text-slate-500 mt-1 line-clamp-2">{selected.description}</p>
                )}
                <p className="font-black text-emerald-700 font-mono mt-2">
                  {fmt(selected.sellingPrice)}
                </p>
              </div>
            </div>

            <form
              onSubmit={handleSubmitOrder}
              className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 sm:p-6 space-y-4"
            >
              <h3 className="font-black text-slate-800">معلومات الطلب</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>الاسم الكامل *</label>
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    value={form.customerName}
                    onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                    className={inputClass}
                    placeholder="مثال: محمد بن أحمد"
                  />
                </div>
                <div>
                  <label className={labelClass}>رقم الهاتف *</label>
                  <input
                    type="tel"
                    required
                    autoComplete="tel"
                    dir="ltr"
                    value={form.customerPhone}
                    onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
                    className={`${inputClass} font-mono text-left`}
                    placeholder="05 50 00 00 00"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>الولاية *</label>
                  <select
                    required
                    value={form.wilayaCode}
                    onChange={(e) => setForm({ ...form, wilayaCode: e.target.value })}
                    className={inputClass}
                  >
                    <option value="">اختر الولاية</option>
                    {(data?.deliveryRates ?? []).map((rate) => (
                      <option key={rate.wilayaCode} value={rate.wilayaCode}>
                        {rate.wilayaCode} - {rate.wilayaName}
                      </option>
                    ))}
                  </select>
                  {data && data.deliveryRates.length === 0 && (
                    <p className="text-xs text-rose-600 mt-1">
                      لا توجد أسعار توصيل متاحة حاليًا، تعذر إتمام الطلب
                    </p>
                  )}
                </div>
                <div>
                  <label className={labelClass}>الكمية *</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setQuantity(form.quantity + 1)}
                      className="w-10 h-[42px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700"
                      aria-label="زيادة الكمية"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      min="1"
                      required
                      value={form.quantity}
                      onChange={(e) => setQuantity(parseInt(e.target.value, 10))}
                      className={`${inputClass} font-mono text-center`}
                    />
                    <button
                      type="button"
                      onClick={() => setQuantity(form.quantity - 1)}
                      className="w-10 h-[42px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700"
                      aria-label="إنقاص الكمية"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className={labelClass}>العنوان *</label>
                <input
                  type="text"
                  required
                  autoComplete="street-address"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className={inputClass}
                  placeholder="الحي، الشارع، البلدية..."
                />
              </div>

              <div>
                <label className={labelClass}>طريقة التوصيل *</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, deliveryType: 'home' })}
                    aria-pressed={form.deliveryType === 'home'}
                    className={`p-3.5 rounded-2xl border-2 text-right transition-colors ${
                      form.deliveryType === 'home'
                        ? 'border-emerald-500 bg-emerald-50/60'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <Home className="w-5 h-5 text-emerald-600 mb-1.5" />
                    <span className="block text-sm font-bold text-slate-800">توصيل للمنزل</span>
                    <span className="block text-xs text-slate-500 font-mono mt-0.5">
                      {selectedRate ? fmt(selectedRate.homeDeliveryPrice) : 'اختر الولاية أولًا'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, deliveryType: 'desk' })}
                    aria-pressed={form.deliveryType === 'desk'}
                    className={`p-3.5 rounded-2xl border-2 text-right transition-colors ${
                      form.deliveryType === 'desk'
                        ? 'border-emerald-500 bg-emerald-50/60'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <Building2 className="w-5 h-5 text-emerald-600 mb-1.5" />
                    <span className="block text-sm font-bold text-slate-800">استلام من المكتب</span>
                    <span className="block text-xs text-slate-500 font-mono mt-0.5">
                      {selectedRate ? fmt(selectedRate.deskDeliveryPrice) : 'اختر الولاية أولًا'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Coupon */}
              <div>
                <label className={labelClass}>كود الخصم (اختياري)</label>
                {appliedCoupon ? (
                  <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <span className="flex items-center gap-2 text-sm font-bold text-emerald-800">
                      <TicketPercent className="w-4 h-4" />
                      <span dir="ltr" className="font-mono">{appliedCoupon.code}</span>
                      <span className="font-mono">-{fmt(discount)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      className="text-xs font-bold text-rose-600 hover:text-rose-700"
                    >
                      إزالة
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      className={`${inputClass} font-mono text-left flex-1`}
                      placeholder="WELCOME10"
                    />
                    <button
                      type="button"
                      onClick={handleApplyCoupon}
                      disabled={validatingCoupon}
                      className="px-5 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:bg-slate-300 text-white text-sm font-bold transition-colors flex-shrink-0"
                    >
                      {validatingCoupon ? 'جاري التحقق...' : 'تطبيق'}
                    </button>
                  </div>
                )}
                {couponMessage && (
                  <p
                    className={`text-xs font-semibold mt-1.5 ${
                      couponMessage.ok ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {couponMessage.text}
                  </p>
                )}
              </div>

              {/* Totals */}
              <div className="bg-slate-50 rounded-2xl border border-slate-100 p-4 space-y-2 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>
                    المجموع الفرعي ({form.quantity} × {fmt(selected.sellingPrice)})
                  </span>
                  <span className="font-mono font-semibold">{fmt(subtotal)}</span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>خصم الكوبون</span>
                    <span className="font-mono font-bold">-{fmt(discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span className="flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-slate-400" />
                    رسوم التوصيل
                  </span>
                  <span className="font-mono font-semibold">
                    {selectedRate ? fmt(deliveryFee) : '—'}
                  </span>
                </div>
                <div className="flex justify-between items-center border-t border-slate-200/80 pt-2.5">
                  <span className="font-black text-slate-800">المجموع الكلي</span>
                  <span className="font-mono font-black text-lg text-emerald-700">{fmt(total)}</span>
                </div>
                <p className="flex items-center gap-1.5 text-xs text-slate-500 pt-1">
                  <Banknote className="w-4 h-4 text-emerald-600" />
                  الدفع نقدًا عند استلام الطلب، بدون دفع مسبق
                </p>
              </div>

              {submitError && (
                <p className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  {submitError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || !data || data.deliveryRates.length === 0}
                className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 text-white font-black shadow-lg shadow-emerald-600/20 transition-colors"
              >
                {submitting ? 'جاري إرسال الطلب...' : `تأكيد الطلب — ${fmt(total)}`}
              </button>
            </form>
          </div>
        ) : (
          /* Product grid */
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
              <div className="relative flex-1 sm:max-w-md">
                <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ابحث عن منتج..."
                  aria-label="بحث في المنتجات"
                  className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-emerald-500"
                />
              </div>
              {categories.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                  <button
                    onClick={() => setCategory('')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                      category === '' ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    الكل
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setCategory(cat)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                        category === cat ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredProducts.length > 0 ? (
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5">
                {filteredProducts.map((product) => {
                  const outOfStock = product.isOutOfStock || product.stockQuantity <= 0;
                  return (
                    <article
                      key={product.id}
                      className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden flex flex-col"
                    >
                      <div className="relative">
                        <ProductImage key={product.id} product={product} className="w-full aspect-square" />
                        <span
                          className={`absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                            outOfStock
                              ? 'bg-rose-600 text-white'
                              : 'bg-emerald-600 text-white'
                          }`}
                        >
                          {outOfStock ? 'نفدت الكمية' : 'متوفر'}
                        </span>
                      </div>
                      <div className="p-3.5 sm:p-4 flex flex-col flex-1">
                        {product.category && (
                          <span className="text-xs font-bold text-emerald-700 mb-1">
                            {product.category}
                          </span>
                        )}
                        <h2 className="font-bold text-slate-800 text-sm sm:text-base leading-snug line-clamp-2">
                          {product.name}
                        </h2>
                        {product.description && (
                          <p className="text-xs sm:text-sm text-slate-500 mt-1 line-clamp-2">
                            {product.description}
                          </p>
                        )}
                        <p className="font-black text-emerald-700 font-mono mt-2">
                          {fmt(product.sellingPrice)}
                        </p>
                        <button
                          onClick={() => openCheckout(product)}
                          disabled={outOfStock}
                          className="mt-auto pt-3 w-full"
                        >
                          <span
                            className={`block w-full py-2.5 rounded-xl text-sm font-bold text-center transition-colors ${
                              outOfStock
                                ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            }`}
                          >
                            {outOfStock ? 'غير متوفر حاليًا' : 'اطلب الآن'}
                          </span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-20 text-slate-400 space-y-2">
                <Package className="w-12 h-12 mx-auto text-slate-300" />
                <p className="text-sm font-medium">
                  {search || category
                    ? 'لا منتجات تطابق بحثك، جرّب كلمة أخرى'
                    : 'لا توجد منتجات في هذا المتجر بعد'}
                </p>
              </div>
            )}
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200/70 mt-4">
        <p className="max-w-6xl mx-auto px-4 py-5 text-center text-xs text-slate-400">
          {storeName} — الدفع عند الاستلام، توصيل لجميع الولايات
        </p>
      </footer>
    </div>
  );
};
