import { useState, type FormEvent } from 'react';
import { Check, MapPin, Pencil, Plus, Users, X } from 'lucide-react';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { formatTokens } from '../../lib/format';
import { saveDeliveryRoute, saveServiceArea } from '../../services/catalogService';
import type {
  AppUser,
  DeliveryRoute,
  OrderRecord,
  ServiceArea,
} from '../../types/domain';

interface RoutesAndAreasProps {
  user: AppUser;
  areas: ServiceArea[];
  routes: DeliveryRoute[];
  staff: AppUser[];
  orders: OrderRecord[];
  currency: string;
  onRefresh: () => void;
}

export function RoutesAndAreas({
  user,
  areas,
  routes,
  staff,
  orders,
  onRefresh,
}: RoutesAndAreasProps) {
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [governorate, setGovernorate] = useState('القليوبية');
  const [city, setCity] = useState('بنها');
  const [district, setDistrict] = useState('');
  const [areaName, setAreaName] = useState('');
  const [areaFee, setAreaFee] = useState('');
  const [selectedAreaRepIds, setSelectedAreaRepIds] = useState<string[]>([]);

  const [routeName, setRouteName] = useState('');
  const [routeType, setRouteType] = useState<'pickup' | 'delivery'>('pickup');
  const [selectedAreaId, setSelectedAreaId] = useState('');
  const [selectedRepId, setSelectedRepId] = useState('');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const couriers = staff.filter((s) => s.role === 'delivery_rep' && s.status === 'active');
  const candidateOrders = orders.filter((o) =>
    routeType === 'pickup'
      ? ['awaiting_pickup', 'assigned_for_pickup'].includes(o.status)
      : ['ready_for_delivery', 'assigned_for_delivery'].includes(o.status)
  );

  const toggleAreaRep = (repId: string) => {
    setSelectedAreaRepIds((prev) =>
      prev.includes(repId) ? prev.filter((id) => id !== repId) : [...prev, repId]
    );
  };

  const resetAreaForm = () => {
    setEditingAreaId(null);
    setGovernorate('القليوبية');
    setCity('بنها');
    setDistrict('');
    setAreaName('');
    setAreaFee('');
    setSelectedAreaRepIds([]);
  };

  const startEditArea = (area: ServiceArea) => {
    setEditingAreaId(area.id);
    setGovernorate(area.governorate);
    setCity(area.city);
    setDistrict(area.district);
    setAreaName(area.areaName);
    setAreaFee(area.areaFee !== null && area.areaFee !== undefined ? String(area.areaFee) : '');
    setSelectedAreaRepIds(Array.isArray(area.assignedRepIds) ? area.assignedRepIds : []);
    setError(null);
    setSuccess(null);
  };

  const handleSaveArea = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const existing = editingAreaId ? areas.find((a) => a.id === editingAreaId) : undefined;
      await saveServiceArea(
        {
          governorate: governorate.trim(),
          city: city.trim(),
          district: district.trim(),
          areaName: areaName.trim(),
          areaFee: areaFee === '' ? null : Number(areaFee),
          active: existing ? existing.active : true,
          assignedRepIds: selectedAreaRepIds,
        },
        user,
        editingAreaId ?? undefined
      );
      setSuccess(
        editingAreaId
          ? `تم تحديث المنطقة وتعيين ${selectedAreaRepIds.length} مندوب بنجاح.`
          : `تمت إضافة المنطقة وتعيين ${selectedAreaRepIds.length} مندوب بنجاح.`
      );
      resetAreaForm();
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ المنطقة.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAreaActive = async (area: ServiceArea) => {
    setBusy(true);
    setError(null);
    try {
      await saveServiceArea({ ...area, active: !area.active }, user, area.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث حالة المنطقة.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRoute = async (e: FormEvent) => {
    e.preventDefault();
    const area = areas.find((a) => a.id === selectedAreaId);
    const rep = couriers.find((c) => c.uid === selectedRepId);
    if (!area || !rep) {
      setError('يرجى اختيار المنطقة والمندوب.');
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await saveDeliveryRoute(
        {
          name: routeName.trim(),
          routeType,
          areaId: area.id,
          areaName: `${area.city} - ${area.areaName}`,
          repId: rep.uid,
          repName: rep.fullName,
          orderIds: selectedOrderIds,
          completedOrderIds: [],
          status: 'active',
        },
        user
      );
      setRouteName('');
      setSelectedOrderIds([]);
      setSuccess('تم إنشاء خط السير وتعيينه للمندوب.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء خط السير.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
      {success && <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Service Areas & Assigned Couriers */}
      <form
        onSubmit={(e) => void handleSaveArea(e)}
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#0F2540] flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[#0D9488]" />
              <span>
                {editingAreaId ? 'تعديل المنطقة وتعيين المناديب' : 'إضافة منطقة خدمة وتعيين مندوبيها'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              أضف مناطق العمل (مثل مناطق بنها) وحدد المناديب المسؤولين عن كل منطقة — عند إنشاء أي طلب
              في المنطقة يصل إشعار فوري بكل تفاصيل العميل لجميع مناديبها والإدارة.
            </p>
          </div>
          {editingAreaId && (
            <button
              type="button"
              onClick={resetAreaForm}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>إلغاء التعديل</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            required
            value={governorate}
            onChange={(e) => setGovernorate(e.target.value)}
            placeholder="المحافظة (مثال: القليوبية)"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
          />
          <input
            type="text"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="المدينة (مثال: بنها)"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
          />
          <input
            type="text"
            required
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            placeholder="الحي / القطاع"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
          />
          <input
            type="text"
            required
            value={areaName}
            onChange={(e) => setAreaName(e.target.value)}
            placeholder="اسم المنطقة"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
          />
          <input
            type="number"
            min={0}
            step="0.5"
            value={areaFee}
            onChange={(e) => setAreaFee(e.target.value)}
            placeholder="رسوم المنطقة (توكن) — اختياري"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-xs"
          />
        </div>

        {/* Multi-Courier Picker */}
        <div className="rounded-xl border border-slate-200 bg-[#F4F6F9] p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F2540]">
            <Users className="h-4 w-4 text-[#0D9488]" />
            <span>
              اختر المناديب المسؤولين عن هذه المنطقة (يمكن اختيار مندوبين أو أكثر) — المحدد:{' '}
              <span className="font-mono text-[#0D9488]">{selectedAreaRepIds.length}</span>
            </span>
          </div>

          {couriers.length === 0 ? (
            <p className="text-xs text-amber-700">
              لا يوجد حسابات مناديب نشطة بعد. أضف حسابات المناديب (بدور مندوب توصيل) من قسم «فريق
              العمل والصلاحيات» لتظهر هنا.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {couriers.map((rep) => {
                const checked = selectedAreaRepIds.includes(rep.uid);
                return (
                  <button
                    key={rep.uid}
                    type="button"
                    onClick={() => toggleAreaRep(rep.uid)}
                    className={`min-h-[38px] inline-flex items-center gap-2 rounded-lg border px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                      checked
                        ? 'border-[#0D9488] bg-[#0D9488] text-white'
                        : 'border-slate-300 bg-white text-[#0F2540] hover:border-[#0D9488]'
                    }`}
                  >
                    {checked && <Check className="h-3.5 w-3.5" />}
                    <span>{rep.fullName}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={busy}
          className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2540] px-5 text-xs font-semibold text-white hover:bg-[#163254] disabled:opacity-50 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>{editingAreaId ? 'حفظ تعديلات المنطقة والمناديب' : 'إضافة المنطقة'}</span>
        </button>

        {areas.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
            {areas.map((a) => {
              const repNames = (Array.isArray(a.assignedRepIds) ? a.assignedRepIds : [])
                .map((id) => staff.find((s) => s.uid === id)?.fullName)
                .filter(Boolean);
              return (
                <div
                  key={a.id}
                  className={`rounded-xl border p-4 text-xs space-y-2 ${
                    a.active ? 'border-slate-200 bg-[#F4F6F9]' : 'border-slate-200 bg-slate-100 opacity-70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-sm text-[#0F2540]">{a.areaName}</p>
                      <p className="text-slate-500 mt-0.5">
                        {a.governorate} · {a.city} · {a.district}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold ${
                        a.active ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {a.active ? 'نشطة' : 'متوقفة'}
                    </span>
                  </div>

                  {a.areaFee !== null && a.areaFee !== undefined && (
                    <p className="font-mono text-[#0D9488] font-medium">
                      رسوم المنطقة: {formatTokens(a.areaFee)}
                    </p>
                  )}

                  <div className="pt-1 border-t border-slate-200/80">
                    <p className="text-[11px] font-semibold text-slate-600 mb-1">
                      المناديب المسؤولون ({repNames.length}):
                    </p>
                    {repNames.length === 0 ? (
                      <p className="text-[11px] text-amber-700">لم يتم تعيين مناديب بعد</p>
                    ) : (
                      <p className="text-[11px] text-[#0F2540] font-medium">
                        {repNames.join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => startEditArea(a)}
                      className="inline-flex items-center gap-1 text-[#0D9488] font-semibold hover:underline cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>تعديل / تعيين المناديب</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleAreaActive(a)}
                      className="text-slate-600 hover:underline cursor-pointer"
                    >
                      {a.active ? 'إيقاف' : 'تفعيل'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </form>

      {/* Route Builder */}
      <form
        onSubmit={(e) => void handleCreateRoute(e)}
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <h2 className="text-base font-bold text-[#0F2540]">إنشاء خط سير (Route)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={routeName}
            onChange={(e) => setRouteName(e.target.value)}
            placeholder="اسم الخط (مثال: استلام مسائي 1)"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
          />
          <select
            value={routeType}
            onChange={(e) => setRouteType(e.target.value as 'pickup' | 'delivery')}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="pickup">خط استلام</option>
            <option value="delivery">خط توصيل</option>
          </select>
          <select
            required
            value={selectedAreaId}
            onChange={(e) => setSelectedAreaId(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="">اختر المنطقة...</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.city} — {a.areaName}
              </option>
            ))}
          </select>
          <select
            required
            value={selectedRepId}
            onChange={(e) => setSelectedRepId(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="">اختر المندوب...</option>
            {couriers.map((c) => (
              <option key={c.uid} value={c.uid}>
                {c.fullName}
              </option>
            ))}
          </select>
        </div>

        {candidateOrders.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {candidateOrders.map((o) => {
              const checked = selectedOrderIds.includes(o.id);
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() =>
                    setSelectedOrderIds((prev) =>
                      checked ? prev.filter((id) => id !== o.id) : [...prev, o.id]
                    )
                  }
                  className={`rounded-lg border px-3 py-1.5 font-mono text-xs cursor-pointer ${
                    checked
                      ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0F766E]'
                      : 'border-slate-300 text-slate-600'
                  }`}
                >
                  {o.orderNumber}
                </button>
              );
            })}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || areas.length === 0 || couriers.length === 0}
          className="min-h-[40px] rounded-lg bg-[#0D9488] px-5 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
        >
          حفظ وتعيين خط السير
        </button>
      </form>

      {routes.length === 0 ? (
        <EmptyState title="لا توجد خطوط سير مسجلة بعد" />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {routes.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-slate-200 bg-white p-4 text-xs space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <p className="font-bold text-sm text-[#0F2540]">{r.name}</p>
                <span className="text-[#0D9488] font-medium">
                  {r.routeType === 'pickup' ? 'استلام' : 'توصيل'} ·{' '}
                  {r.status === 'closed' ? 'مغلق' : 'نشط'}
                </span>
              </div>
              <p className="text-slate-600">
                المنطقة: {r.areaName} · المندوب: {r.repName}
              </p>
              <p className="text-slate-500 font-mono">عدد الطلبات بالخط: {r.orderIds.length}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
