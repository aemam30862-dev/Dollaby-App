import { useState, type FormEvent } from 'react';
import { ImagePlus, Loader2, Plus } from 'lucide-react';
import { BannerNotice, EmptyState } from '../../components/ui/EmptyState';
import { formatDateTime, formatTokens } from '../../lib/format';
import {
  createPricingVersion,
  initializeCatalogAndSettings,
  saveClothingItem,
  uploadCatalogImage,
} from '../../services/catalogService';
import type {
  AppUser,
  ClothingItem,
  PricingVersion,
  SystemSettings,
} from '../../types/domain';

interface CatalogAndPricingProps {
  user: AppUser;
  catalog: ClothingItem[];
  pricingVersions: PricingVersion[];
  settings: SystemSettings;
  onRefresh: () => void;
}

export function CatalogAndPricing({
  user,
  catalog,
  pricingVersions,
  settings,
  onRefresh,
}: CatalogAndPricingProps) {
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [category, setCategory] = useState('ملابس يومية');
  const [price, setPrice] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [versionCode, setVersionCode] = useState(`v${pricingVersions.length + 2}`);
  const [expressFee, setExpressFee] = useState(
    settings.expressFee !== null ? String(settings.expressFee) : ''
  );
  const [versionNotes, setVersionNotes] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSaveItem = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await saveClothingItem(
        {
          nameAr: nameAr.trim(),
          nameEn: nameEn.trim(),
          category: category.trim(),
          description: description.trim(),
          imageUrl,
          regularPrice: price === '' ? null : Number(price),
          active: true,
          displayOrder: catalog.length + 1,
        },
        user,
        editingId ?? undefined
      );
      setNameAr('');
      setNameEn('');
      setPrice('');
      setDescription('');
      setImageUrl('');
      setEditingId(null);
      setSuccess('تم حفظ الصنف في الكتالوج.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الصنف.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (item: ClothingItem) => {
    setBusy(true);
    try {
      await saveClothingItem({ ...item, active: !item.active }, user, item.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الصنف.');
    } finally {
      setBusy(false);
    }
  };

  const handleInitSuggested = async () => {
    setBusy(true);
    setError(null);
    try {
      await initializeCatalogAndSettings(user);
      setSuccess('تمت إضافة الأصناف الأساسية بدون أسعار مفترضة — يرجى تحديد الأسعار الفعلية لكل صنف.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر التهيئة الأولية.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePricingVersion = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await createPricingVersion({
        versionCode,
        expressFee: expressFee === '' ? null : Number(expressFee),
        notes: versionNotes,
        effectiveFrom: new Date().toISOString(),
        actor: user,
      });
      setVersionNotes('');
      setSuccess('تم اعتماد نسخة تسعير جديدة وتحديث رسوم الإكسبريس.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ نسخة التسعير.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && <BannerNotice tone="error" message={error} onDismiss={() => setError(null)} />}
      {success && <BannerNotice tone="success" message={success} onDismiss={() => setSuccess(null)} />}

      {/* Add / Edit Item Form */}
      <form
        onSubmit={handleSaveItem}
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[#0F2540]">
            {editingId ? 'تعديل صنف ملابس' : 'إضافة صنف إلى كتالوج الملابس'}
          </h2>
          {catalog.length === 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={handleInitSuggested}
              className="rounded-lg border border-[#0D9488] bg-[#F0FDFA] px-3 py-1.5 text-xs font-semibold text-[#0F766E] cursor-pointer"
            >
              إضافة الأصناف الافتراضية (بدون أسعار)
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={nameAr}
            onChange={(e) => setNameAr(e.target.value)}
            placeholder="الاسم بالعربية (مثال: قميص)"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
          />
          <input
            type="text"
            dir="ltr"
            value={nameEn}
            onChange={(e) => setNameEn(e.target.value)}
            placeholder="English Name (optional)"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs text-right"
          />
          <input
            type="text"
            required
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="التصنيف"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
          />
          <input
            type="number"
            min={0}
            step="0.5"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="سعر الكي (توكن) — اختياري"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[220px]">
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="وصف مختصر (اختياري)"
              className="flex-1 min-h-[38px] rounded-lg border border-slate-300 px-3 text-xs"
            />
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0D9488] cursor-pointer whitespace-nowrap">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
              <span>{imageUrl ? 'تم رفع الصورة' : 'صورة الصنف'}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setUploading(true);
                  try {
                    const url = await uploadCatalogImage(file);
                    setImageUrl(url);
                  } catch {
                    setError('تعذر رفع الصورة. تأكد من تفعيل Firebase Storage.');
                  } finally {
                    setUploading(false);
                  }
                }}
              />
            </label>
          </div>

          <div className="flex gap-2">
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setNameAr('');
                  setNameEn('');
                  setPrice('');
                  setDescription('');
                  setImageUrl('');
                }}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 text-xs"
              >
                إلغاء
              </button>
            )}
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#0F2540] px-5 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{editingId ? 'حفظ التعديل' : 'إضافة الصنف'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Catalog List */}
      {catalog.length === 0 ? (
        <EmptyState title="الكتالوج فارغ" description="أضف أصناف الملابس أو استخدم زر الأصناف الافتراضية أعلاه." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm text-right">
            <thead className="border-b border-slate-200 bg-[#F4F6F9] text-xs text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">الصنف</th>
                <th className="px-4 py-3 font-semibold">التصنيف</th>
                <th className="px-4 py-3 font-semibold">سعر المرجع</th>
                <th className="px-4 py-3 font-semibold">الحالة</th>
                <th className="px-4 py-3 font-semibold">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {catalog.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-semibold text-[#0F2540]">
                    {item.nameAr}{' '}
                    {item.nameEn && <span className="font-normal text-slate-400">· {item.nameEn}</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{item.category}</td>
                  <td className="px-4 py-3 font-mono tabular-nums text-[#0F2540]">
                    {formatTokens(item.regularPrice)}
                  </td>
                  <td className="px-4 py-3">
                    <span className={item.active ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                      {item.active ? 'مفعل' : 'معطل'}
                    </span>
                  </td>
                  <td className="px-4 py-3 flex gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(item.id);
                        setNameAr(item.nameAr);
                        setNameEn(item.nameEn ?? '');
                        setCategory(item.category);
                        setPrice(item.regularPrice !== null ? String(item.regularPrice) : '');
                        setDescription(item.description ?? '');
                        setImageUrl(item.imageUrl ?? '');
                      }}
                      className="text-[#0D9488] hover:underline cursor-pointer"
                    >
                      تعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(item)}
                      className="text-slate-600 hover:underline cursor-pointer"
                    >
                      {item.active ? 'تعطيل' : 'تفعيل'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Express Fee & Pricing Versions */}
      <form
        onSubmit={handleCreatePricingVersion}
        className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <h3 className="text-base font-bold text-[#0F2540]">إدارة رسوم الإكسبريس وإصدارات التسعير</h3>
        <p className="text-xs text-slate-500">
          الإصدار النشط حالياً: <span className="font-mono font-semibold">{settings.activePricingVersion}</span> ·
          رسوم الإكسبريس الحالية: <span className="font-mono font-semibold">{formatTokens(settings.expressFee)}</span>
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={versionCode}
            onChange={(e) => setVersionCode(e.target.value)}
            placeholder="رمز الإصدار (v2)"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-xs"
          />
          <input
            type="number"
            min={0}
            step="0.5"
            value={expressFee}
            onChange={(e) => setExpressFee(e.target.value)}
            placeholder="رسوم إكسبريس (توكن)"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 font-mono text-xs"
          />
          <input
            type="text"
            value={versionNotes}
            onChange={(e) => setVersionNotes(e.target.value)}
            placeholder="ملاحظة / سبب التحديث"
            className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
          />
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] rounded-lg bg-[#0D9488] px-4 text-xs font-semibold text-white cursor-pointer"
          >
            اعتماد إصدار تسعير
          </button>
        </div>

        {pricingVersions.length > 0 && (
          <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs text-slate-600">
            {pricingVersions.slice(0, 6).map((v) => (
              <div key={v.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  <span className="font-mono font-semibold text-[#0F2540]">{v.versionCode}</span> ·
                  إكسبريس: {formatTokens(v.expressFee)}
                  {v.notes ? ` · ${v.notes}` : ''}
                </span>
                <span className="font-mono text-slate-400">{formatDateTime(v.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </form>
    </div>
  );
}
