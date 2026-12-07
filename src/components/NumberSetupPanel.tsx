import { Check, KeyRound, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { COUNTRIES, formatSubscriberDigits, getCountryByCode, normalizePhoneDigits } from '../data/countries.ts';
import type { CountryInfo, UserLineAccount, VipNumberOption } from '../types.ts';

interface NumberSetupPanelProps {
  isGuestTab: boolean;
  onClaimed: (account: UserLineAccount, wsTicket: string) => void;
}

export function NumberSetupPanel({ isGuestTab, onClaimed }: NumberSetupPanelProps) {
  const [mode, setMode] = useState<'create' | 'restore'>('create');
  const [selectedCountry, setSelectedCountry] = useState<CountryInfo>(COUNTRIES[0]);
  const [countrySearch, setCountrySearch] = useState('');
  const [vipNumbers, setVipNumbers] = useState<VipNumberOption[]>([]);
  const [loadingVip, setLoadingVip] = useState(false);

  const [numberMode, setNumberMode] = useState<'vip' | 'custom'>('vip');
  const [selectedVip, setSelectedVip] = useState<VipNumberOption | null>(null);
  const [customDigits, setCustomDigits] = useState('');
  const [customCheck, setCustomCheck] = useState<{
    checking: boolean;
    available: boolean | null;
    formatted?: string;
    message?: string;
  }>({ checking: false, available: null });

  const [displayName, setDisplayName] = useState('');
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Restore mode state
  const [restoreNumber, setRestoreNumber] = useState('');
  const [restorePin, setRestorePin] = useState('');

  const fetchAvailableNumbers = useCallback(async (countryCode: string) => {
    setLoadingVip(true);
    setError(null);
    try {
      const res = await fetch(`/api/numbers/available?country=${encodeURIComponent(countryCode)}`);
      if (!res.ok) throw new Error('تعذر تحميل الأرقام');
      const data = (await res.json()) as { numbers: VipNumberOption[] };
      setVipNumbers(data.numbers);
      if (data.numbers.length > 0) {
        setSelectedVip(data.numbers[0]);
      } else {
        setSelectedVip(null);
      }
    } catch {
      setError('حدث خطأ أثناء جلب الأرقام المتاحة. حاول مرة أخرى.');
    } finally {
      setLoadingVip(false);
    }
  }, []);

  useEffect(() => {
    void fetchAvailableNumbers(selectedCountry.code);
  }, [fetchAvailableNumbers, selectedCountry.code]);

  // Live check for custom digits
  useEffect(() => {
    if (numberMode !== 'custom') return;
    const clean = normalizePhoneDigits(customDigits);
    if (clean.length < 6) {
      setCustomCheck({
        checking: false,
        available: null,
        message: clean.length > 0 ? 'أكمل كتابة 6 أرقام على الأقل' : undefined,
      });
      return;
    }

    const timer = window.setTimeout(async () => {
      setCustomCheck({ checking: true, available: null });
      try {
        const res = await fetch(
          `/api/numbers/check?country=${encodeURIComponent(selectedCountry.code)}&subscriber=${encodeURIComponent(clean)}`
        );
        const data = (await res.json()) as {
          available: boolean;
          formatted?: string;
          error?: string;
        };
        setCustomCheck({
          checking: false,
          available: data.available,
          formatted: data.formatted,
          message: data.error,
        });
      } catch {
        setCustomCheck({ checking: false, available: null });
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, [customDigits, numberMode, selectedCountry.code]);

  const filteredCountries = COUNTRIES.filter((c) => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.nameAr.includes(q) ||
      c.nameEn.toLowerCase().includes(q) ||
      c.dialCode.includes(q)
    );
  });

  const activeSubscriberDigits =
    numberMode === 'vip'
      ? selectedVip?.subscriberDigits || ''
      : normalizePhoneDigits(customDigits);

  const previewFormatted =
    numberMode === 'vip'
      ? selectedVip?.formatted || ''
      : activeSubscriberDigits
        ? `${selectedCountry.dialCode} ${formatSubscriberDigits(activeSubscriberDigits, selectedCountry.groups)}`
        : `${selectedCountry.dialCode} ...`;

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!activeSubscriberDigits || activeSubscriberDigits.length < 6) {
      setError('اختر رقماً مميزاً أو اكتب رقمك الخاص (6 أرقام على الأقل).');
      return;
    }
    if (numberMode === 'custom' && customCheck.available === false) {
      setError(customCheck.message || 'هذا الرقم غير متاح.');
      return;
    }
    if (pin.trim() && !/^\d{4,6}$/.test(pin.trim())) {
      setError('رمز الاسترداد يجب أن يتكون من 4 إلى 6 أرقام فقط.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/numbers/claim', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          countryCode: selectedCountry.code,
          subscriberDigits: activeSubscriberDigits,
          displayName: displayName.trim(),
          pin: pin.trim() || undefined,
          persistCookie: !isGuestTab,
        }),
      });
      const data = (await res.json()) as {
        account?: UserLineAccount;
        wsTicket?: string;
        error?: string;
      };
      if (!res.ok || !data.account || !data.wsTicket) {
        setError(data.error || 'تعذر تثبيت الرقم. حاول برقم آخر.');
        if (numberMode === 'vip') {
          void fetchAvailableNumbers(selectedCountry.code);
        }
        return;
      }
      onClaimed(data.account, data.wsTicket);
    } catch {
      setError('تعذر الاتصال بالخادم. حاول مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanNum = normalizePhoneDigits(restoreNumber);
    if (!cleanNum || !/^\d{4,6}$/.test(restorePin.trim())) {
      setError('أدخل الرقم الدولي كاملاً مع رمز الاسترداد (4 إلى 6 أرقام).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/numbers/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          number: cleanNum,
          pin: restorePin.trim(),
        }),
      });
      const data = (await res.json()) as {
        account?: UserLineAccount;
        wsTicket?: string;
        error?: string;
      };
      if (!res.ok || !data.account || !data.wsTicket) {
        setError(data.error || 'بيانات الاسترداد غير صحيحة.');
        return;
      }
      onClaimed(data.account, data.wsTicket);
    } catch {
      setError('تعذر الاتصال بالخادم.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="number-setup"
      className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {mode === 'create' ? 'اختر رقمك الدولي الدائم' : 'استعادة رقمك السابق'}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {mode === 'create'
              ? 'حدد الدولة ليظهر مفتاح الاتصال الدولي، ثم اختر رقماً مميزاً أو خصص رقمك الخاص.'
              : 'أدخل رقمك الدولي ورمز الاسترداد لتفعيل خطك على هذا المتصفح.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => {
              setMode('create');
              setError(null);
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap min-h-[38px] ${
              mode === 'create'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            رقم جديد
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('restore');
              setError(null);
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap min-h-[38px] ${
              mode === 'restore'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            لدي رقم سابق
          </button>
        </div>
      </div>

      {mode === 'restore' ? (
        <form onSubmit={handleRestore} className="mt-6 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                الرقم الدولي الكامل
              </label>
              <input
                type="tel"
                dir="ltr"
                value={restoreNumber}
                onChange={(e) => setRestoreNumber(e.target.value)}
                placeholder="+966 55 777 8888"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 font-mono-num text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                رمز الاسترداد (PIN)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                dir="ltr"
                value={restorePin}
                onChange={(e) => setRestorePin(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="••••"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 font-mono-num text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>
          </div>

          {error && (
            <p className="text-sm text-rose-600 font-medium">{error}</p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="h-11 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap"
          >
            <KeyRound className="w-4 h-4" />
            <span>{submitting ? 'جاري التحقق...' : 'استعادة وتفعيل الرقم'}</span>
          </button>
        </form>
      ) : (
        <form onSubmit={handleClaim} className="mt-6 space-y-6">
          {/* Step 1: Country & International Dial Code */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <label className="text-sm font-semibold text-slate-800">
                1. اختر الدولة والمقدمة الدولية
              </label>
              <input
                type="text"
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
                placeholder="ابحث عن دولة أو رمز (+966)..."
                className="h-9 px-3 rounded-lg border border-slate-200 text-xs text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-emerald-600 w-52"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-48 overflow-y-auto pl-1">
              {filteredCountries.map((country) => {
                const active = country.code === selectedCountry.code;
                return (
                  <button
                    key={country.code}
                    type="button"
                    onClick={() => {
                      setSelectedCountry(country);
                      setCustomDigits('');
                      setCustomCheck({ checking: false, available: null });
                    }}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-right transition-colors min-h-[44px] ${
                      active
                        ? 'border-emerald-600 bg-emerald-50/70 text-slate-900'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="text-lg leading-none shrink-0">{country.flag}</span>
                      <span className="text-xs font-semibold truncate">{country.nameAr}</span>
                    </span>
                    <span
                      dir="ltr"
                      className={`text-xs font-mono-num shrink-0 ${
                        active ? 'text-emerald-700 font-bold' : 'text-slate-500'
                      }`}
                    >
                      {country.dialCode}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Selected International Prefix Banner */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="flex items-center gap-2.5 text-sm text-slate-700">
                <span className="text-xl leading-none">{selectedCountry.flag}</span>
                <span className="font-semibold text-slate-900">{selectedCountry.nameAr}</span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>المقدمة الدولية المعتمدة</span>
              </div>
              <span
                dir="ltr"
                className="font-mono-num text-base font-bold text-emerald-700"
              >
                {selectedCountry.dialCode}
              </span>
            </div>
          </div>

          {/* Step 2: VIP Numbers or Custom Number */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <label className="text-sm font-semibold text-slate-800">
                2. اختر رقماً مميزاً أو خصص رقمك
              </label>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setNumberMode('vip')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      numberMode === 'vip'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    أرقام مميزة
                  </button>
                  <button
                    type="button"
                    onClick={() => setNumberMode('custom')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      numberMode === 'custom'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    تخصيص رقم
                  </button>
                </div>

                {numberMode === 'vip' && (
                  <button
                    type="button"
                    onClick={() => void fetchAvailableNumbers(selectedCountry.code)}
                    disabled={loadingVip}
                    className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingVip ? 'animate-spin' : ''}`} />
                    <span>تحديث</span>
                  </button>
                )}
              </div>
            </div>

            {numberMode === 'vip' ? (
              <div className="grid sm:grid-cols-3 gap-2.5">
                {vipNumbers.map((item) => {
                  const isSelected = selectedVip?.normalized === item.normalized;
                  return (
                    <button
                      key={item.normalized}
                      type="button"
                      onClick={() => setSelectedVip(item)}
                      className={`p-3.5 rounded-xl border text-right transition-colors min-h-[68px] flex flex-col justify-between gap-1.5 ${
                        isSelected
                          ? 'border-emerald-600 bg-emerald-50/70'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span className="text-xs font-medium text-slate-500">
                          {item.tierLabel}
                        </span>
                        {isSelected ? (
                          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                      </div>
                      <span
                        dir="ltr"
                        className={`font-mono-num text-sm font-bold tracking-tight block text-left ${
                          isSelected ? 'text-emerald-900' : 'text-slate-900'
                        }`}
                      >
                        {item.formatted}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-stretch rounded-xl border border-slate-300 overflow-hidden bg-white focus-within:ring-2 focus-within:ring-emerald-600/20 focus-within:border-emerald-600">
                  <input
                    type="tel"
                    inputMode="numeric"
                    dir="ltr"
                    maxLength={11}
                    value={customDigits}
                    onChange={(e) => setCustomDigits(normalizePhoneDigits(e.target.value))}
                    placeholder={`${selectedCountry.mobilePrefixes[0] || '50'}1234567`}
                    className="flex-1 h-12 px-4 font-mono-num text-base text-slate-900 focus:outline-none text-left"
                  />
                  <div
                    dir="ltr"
                    className="px-4 bg-slate-50 border-r border-slate-200 flex items-center gap-2 font-mono-num text-sm font-bold text-slate-700 shrink-0"
                  >
                    <span>{selectedCountry.flag}</span>
                    <span>{selectedCountry.dialCode}</span>
                  </div>
                </div>
                <div className="text-xs min-h-[18px]">
                  {customCheck.checking && (
                    <span className="text-slate-500">جاري التحقق من توفر الرقم...</span>
                  )}
                  {!customCheck.checking && customCheck.available === true && (
                    <span className="text-emerald-700 font-medium">
                      متاح للحجز: <span dir="ltr" className="font-mono-num">{customCheck.formatted}</span>
                    </span>
                  )}
                  {!customCheck.checking && customCheck.available === false && (
                    <span className="text-rose-600 font-medium">{customCheck.message}</span>
                  )}
                  {!customCheck.checking && customCheck.available === null && customCheck.message && (
                    <span className="text-slate-500">{customCheck.message}</span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Step 3: Name & Optional Recovery PIN */}
          <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                الاسم الظاهر للمتصلين (اختياري)
              </label>
              <input
                type="text"
                maxLength={32}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="مثال: أحمد · مكتب الرياض"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                رمز استرداد الرقم (4-6 أرقام · اختياري)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                dir="ltr"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="لفتح رقمك من أي جهاز آخر"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 font-mono-num text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>
          </div>

          {error && (
            <p className="text-sm text-rose-600 font-medium">{error}</p>
          )}

          {/* Selected Preview + Claim CTA */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <div>
              <span className="text-xs text-slate-500 block">الرقم المختار لحسابك</span>
              <span
                dir="ltr"
                className="font-mono-num text-lg font-bold text-slate-900 inline-block mt-0.5"
              >
                {previewFormatted}
              </span>
              {getCountryByCode(selectedCountry.code) && (
                <span className="text-xs text-slate-500 mr-2">
                  · {selectedCountry.nameAr}
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || !activeSubscriberDigits}
              className="h-12 px-7 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{submitting ? 'جاري التثبيت...' : 'تثبيت الرقم في حسابي'}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
