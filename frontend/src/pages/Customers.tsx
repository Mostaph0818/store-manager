import React, { useEffect, useState } from 'react';
import { customersApi } from '../api/customers.api';
import { Customer } from '../types';
import { Search, Users } from 'lucide-react';
import toast from 'react-hot-toast';

export const Customers: React.FC = () => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        setLoading(true);
        const res = await customersApi.getCustomers(search || undefined);
        setCustomers(res.data.customers);
      } catch (err: any) {
        toast.error(err.message || 'فشل تحميل العملاء');
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-black text-slate-800 tracking-tight">العملاء</h1>
        <p className="text-sm text-slate-500 mt-1">كل عميل طلب من متجرك، مرتب حسب مجموع مشترياته المستلمة</p>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="ابحث بالاسم أو رقم الهاتف…"
          className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-emerald-500"
        />
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-24">
            <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : customers.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs font-semibold border-b border-slate-100">
                <tr>
                  <th className="px-6 py-3.5">العميل</th>
                  <th className="px-6 py-3.5">الهاتف</th>
                  <th className="px-6 py-3.5">الولاية</th>
                  <th className="px-6 py-3.5">الطلبات</th>
                  <th className="px-6 py-3.5">المستلمة</th>
                  <th className="px-6 py-3.5">مجموع المشتريات</th>
                  <th className="px-6 py-3.5">آخر طلب</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={c.phone} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-6 py-4 font-medium text-slate-900">{c.name}</td>
                    <td className="px-6 py-4 font-mono text-slate-600" dir="ltr">{c.phone}</td>
                    <td className="px-6 py-4 text-slate-600">{c.wilayaName}</td>
                    <td className="px-6 py-4 text-slate-700">{c.orders}</td>
                    <td className="px-6 py-4 text-slate-700">{c.deliveredOrders}</td>
                    <td className="px-6 py-4 font-bold text-slate-800">{c.totalSpent.toLocaleString()} د.ج</td>
                    <td className="px-6 py-4 text-xs text-slate-400 font-mono">
                      {new Date(c.lastOrderAt).toLocaleDateString('ar-DZ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center py-16 text-slate-400 text-sm space-y-2">
            <Users className="w-8 h-8 mx-auto text-slate-300" />
            <p>{search ? 'لا عميل يطابق البحث.' : 'لا عملاء بعد — سيظهرون هنا مع أول طلب.'}</p>
          </div>
        )}
      </div>
    </div>
  );
};
