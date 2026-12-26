import React, { useCallback, useEffect, useState } from 'react';
import { couponsApi, CouponPayload } from '../api/coupons.api';
import { Coupon, CouponType } from '../types';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  Copy,
  Check,
  TicketPercent,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';

interface CouponForm {
  code: string;
  type: CouponType;
  value: string;
  minOrderAmount: string;
  usageLimit: string;
  expiresAt: string;
  isActive: boolean;
}

const EMPTY_FORM: CouponForm = {
  code: '',
  type: 'percent',
  value: '',
  minOrderAmount: '0',
  usageLimit: '',
  expiresAt: '',
  isActive: true,
};

const toLocalInputValue = (iso: string): string => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const isExpired = (coupon: Coupon): boolean =>
  !!coupon.expiresAt && new Date(coupon.expiresAt).getTime() <= Date.now();

const inputClass =
  'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-emerald-500 outline-none text-sm';
const labelClass = 'block text-xs font-bold text-slate-700 mb-1.5';

export const Coupons: React.FC = () => {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [formData, setFormData] = useState<CouponForm>(EMPTY_FORM);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [selectedCoupon, setSelectedCoupon] = useState<Coupon | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const fetchCoupons = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const data = await couponsApi.getAll();
      setCoupons(data);
    } catch (err: any) {
      setLoadError(err.message || 'فشل تحميل الكوبونات');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCoupons();
  }, [fetchCoupons]);

  const handleOpenCreate = () => {
    setEditingCoupon(null);
    setFormData(EMPTY_FORM);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (coupon: Coupon) => {
    setEditingCoupon(coupon);
    setFormData({
      code: coupon.code,
      type: coupon.type,
      value: String(coupon.value),
      minOrderAmount: String(coupon.minOrderAmount ?? 0),
      usageLimit: coupon.usageLimit === null ? '' : String(coupon.usageLimit),
      expiresAt: coupon.expiresAt ? toLocalInputValue(coupon.expiresAt) : '',
      isActive: coupon.isActive,
    });
    setIsFormOpen(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = formData.code.trim().toUpperCase();
    const value = Number(formData.value);
    const minOrderAmount = Number(formData.minOrderAmount) || 0;
    const usageLimit = formData.usageLimit.trim() === '' ? null : Number(formData.usageLimit);

    if (!code) {
      toast.error('يرجى إدخال كود الكوبون');
      return;
    }
    if (code.length < 3 || code.length > 32 || !/^[A-Za-z0-9_-]+$/.test(code)) {
      toast.error('كود الكوبون يجب أن يكون من 3 إلى 32 حرفًا: حروف وأرقام وشرطات فقط، بدون مسافات');
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      toast.error('قيمة الخصم يجب أن تكون أكبر من 0');
      return;
    }
    if (formData.type === 'percent' && (value < 1 || value > 100)) {
      toast.error('النسبة المئوية يجب أن تكون بين 1 و100%');
      return;
    }
    if (minOrderAmount < 0) {
      toast.error('الحد الأدنى للطلب لا يمكن أن يكون سالبًا');
      return;
    }
    if (usageLimit !== null && (!Number.isInteger(usageLimit) || usageLimit < 1)) {
      toast.error('حد الاستعمال يجب أن يكون عددًا صحيحًا أكبر من 0، أو اتركه فارغًا لاستعمال غير محدود');
      return;
    }
    let expiresAt: string | null = null;
    if (formData.expiresAt) {
      const expiry = new Date(formData.expiresAt);
      if (Number.isNaN(expiry.getTime())) {
        toast.error('تاريخ الانتهاء غير صالح');
        return;
      }
      if (expiry.getTime() <= Date.now()) {
        toast.error('تاريخ الانتهاء يجب أن يكون في المستقبل');
        return;
      }
      expiresAt = expiry.toISOString();
    }

    const payload: CouponPayload = {
      code,
      type: formData.type,
      value,
      minOrderAmount,
      usageLimit,
      expiresAt,
      isActive: formData.isActive,
    };

    try {
      setSubmitting(true);
      if (editingCoupon) {
        const updated = await couponsApi.update(editingCoupon.id, payload);
        setCoupons((prev) =>
          prev.map((c) => (c.id === editingCoupon.id ? { ...c, ...updated } : c))
        );
        toast.success('تم تعديل الكوبون بنجاح');
      } else {
        await couponsApi.create(payload);
        toast.success('تم إنشاء الكوبون بنجاح');
        await fetchCoupons();
      }
      setIsFormOpen(false);
    } catch (err: any) {
      toast.error(err.message || 'فشل حفظ الكوبون');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (coupon: Coupon) => {
    try {
      setTogglingId(coupon.id);
      const updated = await couponsApi.update(coupon.id, { isActive: !coupon.isActive });
      setCoupons((prev) =>
        prev.map((c) =>
          c.id === coupon.id ? { ...c, ...updated, isActive: updated?.isActive ?? !coupon.isActive } : c
        )
      );
      toast.success(!coupon.isActive ? 'تم تفعيل الكوبون' : 'تم تعطيل الكوبون');
    } catch (err: any) {
      toast.error(err.message || 'فشل تحديث حالة الكوبون');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!selectedCoupon) return;
    try {
      setSubmitting(true);
      await couponsApi.delete(selectedCoupon.id);
      setCoupons((prev) => prev.filter((c) => c.id !== selectedCoupon.id));
      toast.success('تم حذف الكوبون بنجاح');
      setIsDeleteOpen(false);
    } catch (err: any) {
      toast.error(err.message || 'فشل حذف الكوبون');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyCode = async (coupon: Coupon) => {
    try {
      await navigator.clipboard.writeText(coupon.code);
      setCopiedId(coupon.id);
      toast.success('تم نسخ كود الكوبون');
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast.error('تعذّر نسخ الكود');
    }
  };

  const filteredCoupons = coupons.filter((c) =>
    c.code.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Top Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-800 tracking-tight">الكوبونات</h1>
          <p className="text-sm text-slate-500 mt-1">
            أكواد خصم يستعملها العملاء عند الطلب من متجرك
          </p>
        </div>
        <button
          onClick={handleOpenCreate}
          className="inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-5 py-3 rounded-2xl shadow-lg shadow-emerald-600/20 transition-all hover:scale-[1.02] active:scale-[0.98]"
        >
          <Plus className="w-5 h-5" />
          <span>إنشاء كوبون جديد</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-100 shadow-sm">
        <div className="relative w-full sm:w-80">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث عن كود كوبون..."
            aria-label="بحث في الكوبونات"
            className="w-full pl-4 pr-10 py-2 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:border-emerald-500 outline-none text-sm transition-all"
          />
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
        </div>
      </div>

      {/* Coupons Table */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-24">
            <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : loadError ? (
          <div className="text-center py-16 space-y-3">
            <AlertTriangle className="w-10 h-10 mx-auto text-rose-400" />
            <p className="text-sm font-medium text-slate-600">{loadError}</p>
            <button
              onClick={fetchCoupons}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              إعادة المحاولة
            </button>
          </div>
        ) : filteredCoupons.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-100">
                <tr>
                  <th className="px-6 py-3.5">الكود</th>
                  <th className="px-6 py-3.5">الخصم</th>
                  <th className="px-6 py-3.5">الحد الأدنى للطلب</th>
                  <th className="px-6 py-3.5">الاستعمال</th>
                  <th className="px-6 py-3.5">تاريخ الانتهاء</th>
                  <th className="px-6 py-3.5">الحالة</th>
                  <th className="px-6 py-3.5 text-center">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCoupons.map((coupon) => {
                  const expired = isExpired(coupon);
                  return (
                    <tr key={coupon.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-1.5">
                          <span
                            dir="ltr"
                            className="font-mono font-bold text-slate-800 bg-slate-100 px-2 py-1 rounded-lg"
                          >
                            {coupon.code}
                          </span>
                          <button
                            onClick={() => handleCopyCode(coupon)}
                            className="p-1.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                            title="نسخ الكود"
                            aria-label={`نسخ الكود ${coupon.code}`}
                          >
                            {copiedId === coupon.id ? (
                              <Check className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Copy className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="font-bold text-emerald-700 font-mono">
                          {coupon.type === 'percent'
                            ? `${Number(coupon.value)}%`
                            : `${Number(coupon.value).toLocaleString()} د.ج`}
                        </span>
                        <span className="block text-xs text-slate-400">
                          {coupon.type === 'percent' ? 'نسبة مئوية' : 'مبلغ ثابت'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-slate-600 font-mono">
                        {Number(coupon.minOrderAmount) > 0
                          ? `${Number(coupon.minOrderAmount).toLocaleString()} د.ج`
                          : 'بدون حد أدنى'}
                      </td>
                      <td className="px-6 py-4 text-slate-700 font-mono">
                        {coupon.usageCount}
                        <span className="text-slate-400">
                          {' / '}
                          {coupon.usageLimit === null ? '∞' : coupon.usageLimit}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-xs font-mono">
                        {coupon.expiresAt ? (
                          <span className={expired ? 'text-rose-600 font-bold' : 'text-slate-500'}>
                            {new Date(coupon.expiresAt).toLocaleDateString('ar-DZ')}
                            {expired && ' (منتهي)'}
                          </span>
                        ) : (
                          <span className="text-slate-400">بدون انتهاء</span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                              coupon.isActive && !expired
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {expired ? 'منتهي' : coupon.isActive ? 'نشط' : 'معطّل'}
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={coupon.isActive}
                            aria-label={coupon.isActive ? 'تعطيل الكوبون' : 'تفعيل الكوبون'}
                            disabled={togglingId === coupon.id}
                            onClick={() => handleToggleActive(coupon)}
                            className={`relative w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${
                              coupon.isActive ? 'bg-emerald-500' : 'bg-slate-300'
                            }`}
                          >
                            <span
                              className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${
                                coupon.isActive ? 'right-0.5' : 'right-[22px]'
                              }`}
                            />
                          </button>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => handleOpenEdit(coupon)}
                            className="p-1.5 text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                            title="تعديل الكوبون"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => {
                              setSelectedCoupon(coupon);
                              setIsDeleteOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            title="حذف الكوبون"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center py-16 text-slate-400 text-sm space-y-2">
            <TicketPercent className="w-8 h-8 mx-auto text-slate-300" />
            <p>
              {search
                ? 'لا كوبون يطابق البحث.'
                : 'لا كوبونات بعد — أنشئ أول كوبون خصم لعملائك.'}
            </p>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <Modal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={editingCoupon ? 'تعديل الكوبون' : 'إنشاء كوبون جديد'}
      >
        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div>
            <label className={labelClass}>كود الكوبون *</label>
            <input
              type="text"
              required
              dir="ltr"
              value={formData.code}
              onChange={(e) =>
                setFormData({ ...formData, code: e.target.value.toUpperCase() })
              }
              className={`${inputClass} font-mono font-bold text-left`}
              placeholder="WELCOME10"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>نوع الخصم *</label>
              <select
                value={formData.type}
                onChange={(e) =>
                  setFormData({ ...formData, type: e.target.value as CouponType })
                }
                className={`${inputClass} bg-white`}
              >
                <option value="percent">نسبة مئوية (%)</option>
                <option value="fixed">مبلغ ثابت (د.ج)</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>
                قيمة الخصم {formData.type === 'percent' ? '(%)' : '(د.ج)'} *
              </label>
              <input
                type="number"
                step="any"
                min="0"
                {...(formData.type === 'percent' ? { max: 100 } : {})}
                required
                value={formData.value}
                onChange={(e) => setFormData({ ...formData, value: e.target.value })}
                className={`${inputClass} font-mono font-bold text-emerald-700`}
                placeholder={formData.type === 'percent' ? '10' : '500'}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>الحد الأدنى للطلب (د.ج)</label>
              <input
                type="number"
                step="any"
                min="0"
                value={formData.minOrderAmount}
                onChange={(e) =>
                  setFormData({ ...formData, minOrderAmount: e.target.value })
                }
                className={`${inputClass} font-mono`}
                placeholder="0"
              />
              <p className="text-xs text-slate-400 mt-1">0 يعني بدون حد أدنى</p>
            </div>
            <div>
              <label className={labelClass}>حد الاستعمال (اختياري)</label>
              <input
                type="number"
                step="1"
                min="1"
                value={formData.usageLimit}
                onChange={(e) => setFormData({ ...formData, usageLimit: e.target.value })}
                className={`${inputClass} font-mono`}
                placeholder="غير محدود"
              />
              <p className="text-xs text-slate-400 mt-1">اتركه فارغًا لاستعمال غير محدود</p>
            </div>
          </div>

          <div>
            <label className={labelClass}>تاريخ الانتهاء (اختياري)</label>
            <input
              type="datetime-local"
              value={formData.expiresAt}
              onChange={(e) => setFormData({ ...formData, expiresAt: e.target.value })}
              className={`${inputClass} font-mono`}
            />
            <p className="text-xs text-slate-400 mt-1">اتركه فارغًا إذا لم يكن للكوبون تاريخ انتهاء</p>
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={formData.isActive}
              onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
              className="w-4 h-4 accent-emerald-600"
            />
            <span className="text-sm font-semibold text-slate-700">الكوبون نشط</span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-300 rounded-xl transition-colors shadow-sm"
            >
              {submitting
                ? 'جاري الحفظ...'
                : editingCoupon
                  ? 'حفظ التعديلات'
                  : 'إنشاء الكوبون'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        onConfirm={handleDeleteConfirm}
        title="حذف الكوبون"
        message={`هل أنت متأكد من رغبتك في حذف الكوبون "${selectedCoupon?.code}"؟ لن يتمكن العملاء من استعماله بعد الآن، ولا يمكن التراجع عن هذه العملية.`}
        confirmText="نعم، احذف الكوبون"
        isDestructive
        loading={submitting}
      />
    </div>
  );
};
