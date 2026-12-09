import { Phone, Plus, Star, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { getCountryByCode, normalizePhoneDigits } from '../data/countries.ts';
import type { SavedContact } from '../types.ts';

interface ContactsFavoritesPanelProps {
  contacts: SavedContact[];
  onCallNumber: (normalized: string) => void;
  onSaveContact: (params: {
    normalized: string;
    name: string;
    isFavorite?: boolean;
  }) => Promise<void>;
  onToggleFavorite: (contact: SavedContact) => Promise<void>;
  onDeleteContact: (contactId: string) => Promise<void>;
}

export function ContactsFavoritesPanel({
  contacts,
  onCallNumber,
  onSaveContact,
  onToggleFavorite,
  onDeleteContact,
}: ContactsFavoritesPanelProps) {
  const [filter, setFilter] = useState<'all' | 'favorites'>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [newNumber, setNewNumber] = useState('');
  const [newName, setNewName] = useState('');
  const [newFavorite, setNewFavorite] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible = contacts
    .filter((c) => (filter === 'favorites' ? c.isFavorite : true))
    .sort((a, b) => {
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const clean = normalizePhoneDigits(newNumber);
    if (clean.length < 6) {
      setError('أدخل رقماً دولياً صحيحاً (6 أرقام على الأقل).');
      return;
    }
    setSaving(true);
    try {
      await onSaveContact({
        normalized: clean,
        name: newName,
        isFavorite: newFavorite,
      });
      setNewNumber('');
      setNewName('');
      setShowAdd(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الرقم.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      id="favorites"
      className="bg-white border border-slate-200 rounded-2xl p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            الأرقام المحفوظة والمفضلة
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            احفظ أرقام أصدقائك وميّز المفضلة لسرعة الاتصال
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              الكل ({contacts.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('favorites')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                filter === 'favorites'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              المفضلة ({contacts.filter((c) => c.isFavorite).length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {showAdd ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{showAdd ? 'إغلاق' : 'حفظ رقم'}</span>
          </button>
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                الرقم الدولي
              </label>
              <input
                type="tel"
                dir="ltr"
                value={newNumber}
                onChange={(e) => setNewNumber(normalizePhoneDigits(e.target.value))}
                placeholder="+966 55 777 8888"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono-num text-sm text-slate-900 focus:outline-none focus:border-emerald-600 text-left"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                الاسم
              </label>
              <input
                type="text"
                maxLength={40}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="مثال: مكتب دبي"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={newFavorite}
                onChange={(e) => setNewFavorite(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>إضافة للمفضلة</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
            >
              {saving ? 'جاري الحفظ...' : 'تأكيد الحفظ'}
            </button>
          </div>
          {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}
        </form>
      )}

      <div className="mt-4 space-y-2.5">
        {visible.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            {filter === 'favorites'
              ? 'لا توجد أرقام مفضلة بعد. اضغط على النجمة بجانب أي رقم.'
              : 'لا توجد أرقام محفوظة بعد. اضغط «حفظ رقم» لإضافة أرقام أصدقائك.'}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-2.5">
            {visible.map((item) => {
              const country = getCountryByCode(item.countryCode);
              return (
                <div
                  key={item.id}
                  className="p-3.5 rounded-xl border border-slate-200 hover:border-slate-300 flex items-center justify-between gap-2 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      {country && <span className="shrink-0">{country.flag}</span>}
                      <span className="truncate">{item.name}</span>
                    </div>
                    <div
                      dir="ltr"
                      className="font-mono-num text-xs text-slate-500 mt-0.5 text-left"
                    >
                      {item.formatted}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void onToggleFavorite(item)}
                      aria-label="تبديل المفضلة"
                      className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          item.isFavorite
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-400'
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onCallNumber(item.normalized)}
                      aria-label="اتصال"
                      className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>اتصال</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteContact(item.id)}
                      aria-label="حذف"
                      className="w-8 h-8 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
