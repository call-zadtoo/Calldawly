import type { User } from 'firebase/auth';
import {
  ArrowRight,
  Check,
  Clock,
  Crown,
  KeyRound,
  Lock,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  COUNTRIES,
  GOLDEN_ANNUAL_PRICE_USD,
  analyzeRoyalGoldenNumber,
  formatSubscriberDigits,
  getCountryByCode,
  normalizePhoneDigits,
  normalizeSubscriberForCountry,
} from '../data/countries.ts';
import { isGoldenMembershipActive, type ClaimLineOutcome } from '../hooks/useWebRtcPhone.ts';
import type { CountryInfo, UserLineAccount, VipNumberOption } from '../types.ts';
import { isValidFourDigitPin } from '../utils/pinCrypto.ts';

interface NumberSetupPanelProps {
  firebaseUser: User | null;
  isGuestTab: boolean;
  existingAccount: UserLineAccount | null;
  hasPriorLineAccount?: boolean;
  goldenPriceUsd?: number;
  goldenBonusMode?: boolean;
  onClaimGoldenBonus?: (params: {
    normalized: string;
    formatted: string;
    countryCode: string;
    dialCode: string;
    pin4?: string;
  }) => Promise<void>;
  onOpenGoldenCheckout?: (params: {
    normalized: string;
    formatted: string;
    reasonLabel: string;
    replacesNormalized?: string;
    pendingCountryCode?: string;
    pendingDialCode?: string;
    pendingPinLookupProof?: string;
    pendingPinLockProof?: string;
    pendingPinVerifyHash?: string;
  }) => void;
  onSignInGoogle: () => Promise<void>;
  onClaimPermanent: (params: {
    normalized: string;
    formatted: string;
    countryCode: string;
    dialCode: string;
    displayName: string;
  }) => Promise<ClaimLineOutcome>;
  onClaimWithPin: (params: {
    normalized: string;
    formatted: string;
    countryCode: string;
    dialCode: string;
    displayName: string;
    pin4: string;
  }) => Promise<ClaimLineOutcome>;
  onRestoreWithPin: (params: { normalized: string; pin4: string; countryCode?: string }) => Promise<void>;
  onActivateGuestLine: (account: UserLineAccount, wsTicket: string) => void;
  onCheckAvailability: (normalized: string) => Promise<boolean>;
  onCancelEdit?: () => void;
}

export function NumberSetupPanel({
  firebaseUser,
  isGuestTab,
  existingAccount,
  hasPriorLineAccount = false,
  goldenPriceUsd = GOLDEN_ANNUAL_PRICE_USD,
  goldenBonusMode = false,
  onClaimGoldenBonus,
  onOpenGoldenCheckout,
  onSignInGoogle,
  onClaimPermanent,
  onClaimWithPin,
  onRestoreWithPin,
  onActivateGuestLine,
  onCheckAvailability,
  onCancelEdit,
}: NumberSetupPanelProps) {
  const [panelTab, setPanelTab] = useState<'reserve' | 'restore'>('reserve');
  const [setupStep, setSetupStep] = useState<'choose' | 'confirm'>('choose');

  const [selectedCountry, setSelectedCountry] = useState<CountryInfo>(() => {
    if (existingAccount) {
      return getCountryByCode(existingAccount.countryCode) || COUNTRIES[0];
    }
    return isGuestTab ? COUNTRIES[2] : COUNTRIES[0];
  });
  const [countrySearch, setCountrySearch] = useState('');
  const [standardNumbers, setStandardNumbers] = useState<VipNumberOption[]>([]);
  const [royalNumbers, setRoyalNumbers] = useState<VipNumberOption[]>([]);
  const [loadingVip, setLoadingVip] = useState(false);

  // Side-by-side number tabs: standard ('أرقام متاحة') | royal ('أرقام ملكية') | custom ('تخصيص رقم')
  const [numberTab, setNumberTab] = useState<'standard' | 'royal' | 'custom'>('standard');
  const [selectedNumber, setSelectedNumber] = useState<VipNumberOption | null>(null);
  const [customDigits, setCustomDigits] = useState('');
  const [customCheck, setCustomCheck] = useState<{
    checking: boolean;
    available: boolean | null;
    formatted?: string;
    message?: string;
  }>({ checking: false, available: null });

  const [displayName, setDisplayName] = useState(
    existingAccount?.displayName || firebaseUser?.displayName || ''
  );
  const [pinCode, setPinCode] = useState('');

  // Restore existing line state
  const [restoreCountryCode, setRestoreCountryCode] = useState('PS');
  const [restoreNumber, setRestoreNumber] = useState('');
  const [restorePin, setRestorePin] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const useGoogleOwnership = Boolean(
    firebaseUser && (!existingAccount || existingAccount.authMode === 'google')
  );

  const isBonusReservation = Boolean(
    goldenBonusMode &&
      !isGuestTab &&
      existingAccount &&
      !existingAccount.isGuest &&
      isGoldenMembershipActive(existingAccount) &&
      onClaimGoldenBonus
  );

  const isGoldenLockedFromEdit = Boolean(
    !isBonusReservation && !isGuestTab && existingAccount?.isGolden && !existingAccount.purged
  );

  const bonusSlotsLeft = Math.max(0, 3 - (existingAccount?.extraLines?.length || 0));

  const accountAlreadyHasLine = Boolean(
    hasPriorLineAccount || (existingAccount && !existingAccount.isGuest)
  );

  useEffect(() => {
    if (!displayName && firebaseUser?.displayName) {
      setDisplayName(firebaseUser.displayName.slice(0, 32));
    }
  }, [displayName, firebaseUser]);

  const fetchAvailableNumbers = useCallback(
    async (countryCode: string) => {
      setLoadingVip(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/numbers/available?country=${encodeURIComponent(countryCode)}`
        );
        if (!res.ok) throw new Error('تعذر تحميل الأرقام');
        const data = (await res.json()) as {
          standardNumbers?: VipNumberOption[];
          royalNumbers?: VipNumberOption[];
          numbers: VipNumberOption[];
        };

        const rawStandard = data.standardNumbers || data.numbers.filter((n) => !n.isGolden);
        const rawRoyal = data.royalNumbers || data.numbers.filter((n) => n.isGolden);

        setStandardNumbers(rawStandard);
        setRoyalNumbers(rawRoyal);
        setSelectedNumber((prev) => {
          if (numberTab === 'royal') {
            return (prev && rawRoyal.find((x) => x.normalized === prev.normalized)) || rawRoyal[0] || null;
          }
          return (prev && rawStandard.find((x) => x.normalized === prev.normalized)) || rawStandard[0] || null;
        });
      } catch {
        setError('حدث خطأ أثناء جلب الأرقام المتاحة. حاول مرة أخرى.');
      } finally {
        setLoadingVip(false);
      }
    },
    [numberTab]
  );

  useEffect(() => {
    void fetchAvailableNumbers(selectedCountry.code);
  }, [fetchAvailableNumbers, selectedCountry.code]);

  // Keep selectedNumber in sync when user switches between standard & royal tabs
  const handleSwitchNumberTab = (nextTab: 'standard' | 'royal' | 'custom') => {
    setNumberTab(nextTab);
    setError(null);
    if (nextTab === 'standard') {
      if (!selectedNumber || selectedNumber.isGolden) {
        setSelectedNumber(standardNumbers[0] || null);
      }
    } else if (nextTab === 'royal') {
      if (!selectedNumber || !selectedNumber.isGolden) {
        setSelectedNumber(royalNumbers[0] || null);
      }
    }
  };

  // Live availability check for custom digits in Firestore (automatically strips leading 0)
  useEffect(() => {
    if (numberTab !== 'custom') return;
    const clean = normalizeSubscriberForCountry(customDigits);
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
      const normalized = selectedCountry.dialDigits + clean;
      const formatted = `${selectedCountry.dialCode} ${formatSubscriberDigits(clean, selectedCountry.groups)}`;
      try {
        const available = await onCheckAvailability(normalized);
        setCustomCheck({
          checking: false,
          available,
          formatted,
          message: available ? undefined : 'هذا الرقم محجوز بالفعل، اختر رقماً آخر.',
        });
      } catch {
        setCustomCheck({ checking: false, available: null });
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [customDigits, numberTab, onCheckAvailability, selectedCountry]);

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
    numberTab !== 'custom'
      ? selectedNumber?.subscriberDigits || ''
      : normalizeSubscriberForCountry(customDigits);

  const activeNormalized = activeSubscriberDigits
    ? selectedCountry.dialDigits + activeSubscriberDigits
    : '';

  const previewFormatted =
    numberTab !== 'custom'
      ? selectedNumber?.formatted || ''
      : activeSubscriberDigits
        ? `${selectedCountry.dialCode} ${formatSubscriberDigits(activeSubscriberDigits, selectedCountry.groups)}`
        : `${selectedCountry.dialCode} ...`;

  const customGoldenAnalysis =
    numberTab === 'custom' && activeSubscriberDigits.length >= 6
      ? analyzeRoyalGoldenNumber(activeSubscriberDigits)
      : null;

  const selectedGoldenInfo =
    numberTab !== 'custom'
      ? selectedNumber?.isGolden
        ? { isGolden: true, reasonLabel: selectedNumber.goldenReason || selectedNumber.tierLabel }
        : null
      : customGoldenAnalysis?.isGolden
        ? { isGolden: true, reasonLabel: customGoldenAnalysis.reasonLabel }
        : null;

  const requiresPayment = isBonusReservation
    ? false
    : Boolean(selectedGoldenInfo) || accountAlreadyHasLine;

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setError(null);
    try {
      await onSignInGoogle();
    } finally {
      setSigningIn(false);
    }
  };

  const handleRestoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onRestoreWithPin({
        normalized: restoreNumber,
        pin4: restorePin,
        countryCode: restoreCountryCode,
      });
      if (onCancelEdit) onCancelEdit();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر استعادة الرقم.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleProceedToConfirmStep = async () => {
    setError(null);
    if (!activeSubscriberDigits || activeSubscriberDigits.length < 6) {
      setError('اختر رقماً من القائمة أو اكتب رقمك الخاص (6 أرقام على الأقل).');
      return;
    }
    if (numberTab === 'custom' && customCheck.available === false) {
      setError(customCheck.message || 'هذا الرقم غير متاح.');
      return;
    }
    if (
      existingAccount &&
      (existingAccount.normalized === activeNormalized ||
        existingAccount.extraLines?.some((e) => e.normalized === activeNormalized))
    ) {
      setError('هذا الرقم محجوز بالفعل ضمن أرقام حسابك. اختر رقماً آخر.');
      return;
    }
    if (isBonusReservation && bonusSlotsLeft <= 0) {
      setError('وصلت للحد الأقصى (3 أرقام إضافية مجانية للعضوية الذهبية).');
      return;
    }
    if (numberTab !== 'custom') {
      const ok = await onCheckAvailability(activeNormalized);
      if (!ok) {
        setError('هذا الرقم محجوز لمستخدم آخر. اختر رقماً آخر من القائمة.');
        void fetchAvailableNumbers(selectedCountry.code);
        return;
      }
    }
    setSetupStep('confirm');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isGuestTab) {
      setSubmitting(true);
      try {
        const res = await fetch('/api/ws-guest-ticket', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            countryCode: selectedCountry.code,
            displayName: displayName.trim(),
          }),
        });
        const data = (await res.json()) as {
          wsTicket?: string;
          account?: UserLineAccount;
          error?: string;
        };
        if (!res.ok || !data.wsTicket || !data.account) {
          setError(data.error || 'تعذر تفعيل الخط التجريبي.');
          return;
        }
        onActivateGuestLine(data.account, data.wsTicket);
      } catch {
        setError('تعذر الاتصال بالخادم.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!activeSubscriberDigits || activeSubscriberDigits.length < 6) {
      setError('اختر رقماً أولاً أو اكتب رقمك الخاص (6 أرقام على الأقل).');
      setSetupStep('choose');
      return;
    }

    if (numberTab === 'custom' && customCheck.available === false) {
      setError(customCheck.message || 'هذا الرقم غير متاح.');
      setSetupStep('choose');
      return;
    }

    if (!useGoogleOwnership && !isValidFourDigitPin(pinCode)) {
      setError(
        isBonusReservation
          ? 'أدخل الأرقام الأربعة السرية الحالية للخط لتثبيت الرقم الإضافي.'
          : 'أدخل 4 أرقام سرية لتثبيت ملكية الرقم باسمك.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (isBonusReservation && onClaimGoldenBonus) {
        await onClaimGoldenBonus({
          normalized: activeNormalized,
          formatted: previewFormatted,
          countryCode: selectedCountry.code,
          dialCode: selectedCountry.dialCode,
          pin4: useGoogleOwnership ? undefined : pinCode,
        });
        if (onCancelEdit) onCancelEdit();
        return;
      }

      const outcome = useGoogleOwnership
        ? await onClaimPermanent({
            normalized: activeNormalized,
            formatted: previewFormatted,
            countryCode: selectedCountry.code,
            dialCode: selectedCountry.dialCode,
            displayName: displayName.trim(),
          })
        : await onClaimWithPin({
            normalized: activeNormalized,
            formatted: previewFormatted,
            countryCode: selectedCountry.code,
            dialCode: selectedCountry.dialCode,
            displayName: displayName.trim(),
            pin4: pinCode,
          });

      if (outcome.requiresPayment && onOpenGoldenCheckout) {
        onOpenGoldenCheckout({
          normalized: outcome.normalized,
          formatted: outcome.formatted,
          reasonLabel: outcome.reasonLabel,
          replacesNormalized: outcome.replacesNormalized,
          pendingCountryCode: outcome.pendingCountryCode,
          pendingDialCode: outcome.pendingDialCode,
          pendingPinLookupProof: outcome.pendingPinLookupProof,
          pendingPinLockProof: outcome.pendingPinLockProof,
          pendingPinVerifyHash: outcome.pendingPinVerifyHash,
        });
      }
      if (onCancelEdit) onCancelEdit();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تثبيت الرقم. حاول برقم آخر.');
      if (numberTab !== 'custom') {
        void fetchAvailableNumbers(selectedCountry.code);
      }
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
            {isGuestTab
              ? 'تفعيل خط تجريبي ثانٍ في هذه النافذة'
              : isBonusReservation
                ? `حجز رقم جديد مجاني للعضوية الذهبية (متبقي ${bonusSlotsLeft} من 3)`
                : existingAccount
                  ? 'اختيار رقم جديد أو ترقية الخط'
                  : 'احجز رقمك الدولي الدائم'}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {isGuestTab
              ? 'خط مؤقت لاختبار الاتصال مع خطك الرئيسي على نفس الجهاز.'
              : isBonusReservation
                ? 'أرقام مجانية بالكامل (عادية أو ملكية) تنتهي وتُجدّد مع عضويتك الذهبية، ولا يمكن تغييرها أو حذفها.'
                : 'مسموح برقم واحد لكل حساب (7 أيام فعالة للأرقام القياسية، أو العضوية الذهبية السنوية).'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isGuestTab && !existingAccount && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setPanelTab('reserve');
                  setError(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  panelTab === 'reserve'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                اختيار رقم جديد
              </button>
              <button
                type="button"
                onClick={() => {
                  setPanelTab('restore');
                  setError(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  panelTab === 'restore'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                دخول برقمي (4 أرقام)
              </button>
            </div>
          )}

          {onCancelEdit && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center gap-1.5"
            >
              <X className="w-3.5 h-3.5" />
              <span>إلغاء</span>
            </button>
          )}
        </div>
      </div>

      {/* Optional Google Sign-In Banner */}
      {!isGuestTab && !firebaseUser && !existingAccount && (
        <div className="mt-5 px-4 py-3 rounded-xl bg-slate-50/90 border border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-600 leading-relaxed max-w-md">
            يمكنك تثبيت الرقم عبر <strong className="text-slate-800">4 أرقام سرية</strong> بالأسفل، أو ربط حساب Google (رقم واحد فقط لكل حساب).
          </p>
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleGoogleSignIn()}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{signingIn ? 'جاري الفتح...' : 'حفظ عبر Google'}</span>
          </button>
        </div>
      )}

      {/* Restore / Login by Number + 4-digit PIN */}
      {!isGuestTab && !existingAccount && panelTab === 'restore' ? (
        <form onSubmit={handleRestoreSubmit} className="mt-6 space-y-5">
          <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200/80 text-xs text-emerald-900 leading-relaxed">
            أدخل رقمك الدولي المحجوز مسبقاً والأرقام السرية الأربعة لاستعادة ملكية الرقم باسمك والرد على المكالمات أو ترقية الخط.
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                الدولة
              </label>
              <select
                value={restoreCountryCode}
                onChange={(e) => setRestoreCountryCode(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.nameAr} ({c.dialCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                رقم الموبايل المحجوز
              </label>
              <input
                type="tel"
                inputMode="numeric"
                dir="ltr"
                value={restoreNumber}
                onChange={(e) => setRestoreNumber(normalizePhoneDigits(e.target.value))}
                placeholder="599151222 أو 970599151222"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white font-mono-num text-base text-slate-900 text-left focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                الأرقام الأربعة السرية
              </label>
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                dir="ltr"
                value={restorePin}
                onChange={(e) => setRestorePin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white font-mono-num text-lg tracking-[0.4em] text-center text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>
          </div>

          {error && <p className="text-sm text-rose-600 font-medium">{error}</p>}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || restoreNumber.length < 6 || restorePin.length !== 4}
              className="h-11 px-6 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Unlock className="w-4 h-4 text-emerald-400" />
              <span>{submitting ? 'جاري التحقق...' : 'فتح رقمي وإدارة الخط'}</span>
            </button>
          </div>
        </form>
      ) : !isGuestTab && setupStep === 'confirm' ? (
        /* ================= STEP 2: CONFIRMATION & LOCK PAGE ================= */
        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <button
              type="button"
              onClick={() => {
                setSetupStep('choose');
                setError(null);
              }}
              className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>رجوع لتغيير الرقم المختار</span>
            </button>

            <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
              الخطوة 2 من 2 · تثبيت الرقم
            </span>
          </div>

          {/* Chosen Number Summary Card */}
          <div className="p-4 rounded-2xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[11px] text-slate-400 block">الرقم الذي قمت باختياره</span>
              <div className="flex items-center gap-2.5 mt-1">
                <span className="text-2xl leading-none">{selectedCountry.flag}</span>
                <span dir="ltr" className="font-mono-num text-xl font-extrabold text-white">
                  {previewFormatted}
                </span>
              </div>
              <span className="text-xs text-slate-400 mt-0.5 block">
                {selectedCountry.nameAr}
              </span>
            </div>

            {isBonusReservation ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-extrabold">
                <Crown className="w-4 h-4" />
                <span>رقم إضافي مجاني للعضوية الذهبية</span>
              </span>
            ) : selectedGoldenInfo ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-extrabold">
                <Crown className="w-4 h-4" />
                <span>{selectedGoldenInfo.reasonLabel}</span>
              </span>
            ) : requiresPayment ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-extrabold">
                <Lock className="w-3.5 h-3.5" />
                <span>تفعيل مدفوع (${goldenPriceUsd}/سنة)</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-bold">
                <Clock className="w-3.5 h-3.5" />
                <span>تجربة فعالة 7 أيام</span>
              </span>
            )}
          </div>

          {/* Explicit Terms Banner */}
          {isBonusReservation ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1.5 leading-relaxed">
              <div className="font-extrabold flex items-center gap-1.5 text-amber-900">
                <Crown className="w-4 h-4 text-amber-600 shrink-0" />
                <span>مشمول مجاناً مع عضويتك الذهبية ({bonusSlotsLeft} متاح من 3)</span>
              </div>
              <p>
                يتم تفعيل هذا الرقم الإضافي <strong>مجاناً</strong> على حسابك، وينتهي ويتجدد تلقائياً مع صلاحية عضويتك الذهبية، ولا يمكن تغييره أو حذفه لاحقاً، وتصلك عليه جميع المكالمات والرسائل والإشعارات مباشرة.
              </p>
            </div>
          ) : requiresPayment ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1.5 leading-relaxed">
              <div className="font-extrabold flex items-center gap-1.5 text-amber-900">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  تثبيت مبدئي لمدة 3 أيام — يتطلب تأكيد الدفع (${goldenPriceUsd}/سنة)
                </span>
              </div>
              <p>
                {selectedGoldenInfo
                  ? `الأرقام الملكية المميزة تتطلب العضوية الذهبية ($${goldenPriceUsd} سنوياً). `
                  : `لديك رقم سابق أو مستخدم على هذا الحساب، ولا يمكن تفعيل رقم إضافي أو تبديل الرقم إلا بدفع رسوم $${goldenPriceUsd}/سنة. `}
                سيتم حجز هذا الرقم باسمك <strong>مبدئياً لمدة 3 أيام</strong>؛ وإذا مضت المهلة دون تأكيد الدفع يسقط من حسابك ويعود للجميع.
              </p>
              {existingAccount && !existingAccount.purged && (
                <p className="text-amber-900 font-semibold">
                  ملاحظة: عند دفع الرسوم وتفعيل الرقم الجديد، يبقى رقمك السابق ({existingAccount.formatted}) مغلقاً ومعلقاً في حسابك لمدة 30 يوماً قبل تحريره للجميع.
                </p>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1 leading-relaxed">
              <div className="font-bold flex items-center gap-1.5 text-emerald-900">
                <Clock className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>تجربة 7 أيام فعالة (رقم واحد فقط لكل حساب)</span>
              </div>
              <p>
                يعمل هذا الرقم بكامل المزايا لمدة <strong>7 أيام فقط</strong>. بعد انقضاء الـ 7 أيام يُغلق الوصول إلى الرقم ويبقى محجوزاً في حسابك لمدة <strong>30 يوماً</strong> للترقية بـ ${goldenPriceUsd}/سنة قبل شطبه نهائياً.
              </p>
            </div>
          )}

          {/* Display Name & 4-Digit PIN */}
          {!isBonusReservation ? (
            <div className="grid sm:grid-cols-12 gap-4 pt-1">
              <div className={!useGoogleOwnership ? 'sm:col-span-7' : 'sm:col-span-12'}>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  الاسم الظاهر للمتصلين
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="مثال: أحمد · فلسطين"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              {!useGoogleOwnership && (
                <div className="sm:col-span-5">
                  <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700 mb-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
                    <span>
                      {existingAccount?.authMode === 'pin'
                        ? 'أكّد الأرقام الـ 4 السرية'
                        : '4 أرقام سرية (هويتك)'}
                    </span>
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="\d{4}"
                    maxLength={4}
                    dir="ltr"
                    value={pinCode}
                    onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white font-mono-num text-lg tracking-[0.4em] text-center text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  />
                </div>
              )}
            </div>
          ) : !useGoogleOwnership ? (
            <div className="max-w-xs">
              <label className="flex items-center gap-1.5 text-sm font-medium text-slate-700 mb-1.5">
                <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
                <span>أكّد الأرقام الـ 4 السرية لحسابك</span>
              </label>
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                dir="ltr"
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white font-mono-num text-lg tracking-[0.4em] text-center text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>
          ) : null}

          {!useGoogleOwnership && (
            <p className="text-xs text-slate-500 -mt-2 leading-relaxed">
              {isBonusReservation
                ? 'أدخل الأرقام الأربعة السرية لحسابك لتثبيت الرقم الإضافي وربطه بنفس الحساب.'
                : existingAccount?.authMode === 'pin'
                  ? 'أدخل الأرقام الأربعة السرية الحالية للخط لتثبيت الرقم الجديد مبدئياً لمدة 3 أيام.'
                  : 'بهذه الأرقام الأربعة يصبح الرقم مسجلاً باسمك وتستطيع الدخول به من أي متصفح.'}
            </p>
          )}

          {error && <p className="text-sm text-rose-600 font-medium">{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                setSetupStep('choose');
                setError(null);
              }}
              className="h-11 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
            >
              تغيير الرقم
            </button>

            <button
              type="submit"
              disabled={submitting || (!useGoogleOwnership && pinCode.length !== 4)}
              className={`h-12 px-7 rounded-xl text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                isBonusReservation || requiresPayment
                  ? 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              {isBonusReservation || requiresPayment ? (
                <Crown className="w-4 h-4" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              <span>
                {submitting
                  ? 'جاري التثبيت...'
                  : isBonusReservation
                    ? 'تأكيد وحجز الرقم الإضافي مجاناً'
                    : requiresPayment
                      ? `تثبيت الرقم مبدئياً والانتقال للدفع ($${goldenPriceUsd})`
                      : 'تأكيد وتثبيت الرقم (تفعيل 7 أيام)'}
              </span>
            </button>
          </div>
        </form>
      ) : isGoldenLockedFromEdit ? (
        <div className="mt-6 p-5 rounded-2xl bg-amber-50 border border-amber-300 space-y-3">
          <div className="flex items-center gap-2 text-sm font-extrabold text-amber-950">
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>أصحاب العضوية الذهبية لا يمكنهم تغيير أو حذف أرقامهم المحجوزة</span>
          </div>
          <p className="text-xs text-amber-900 leading-relaxed">
            أرقامك المحجوزة محمية ولا يمكن تعديلها أو حذفها. يمكنك حجز حتى 3 أرقام إضافية مجانية من لوحة حسابك طالما العضوية الذهبية فعالة.
          </p>
          {onCancelEdit && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              العودة إلى لوحة حسابي
            </button>
          )}
        </div>
      ) : (
        /* ================= STEP 1: COUNTRY & NUMBER SELECTION ================= */
        <form
          onSubmit={(e) => {
            if (isGuestTab) {
              void handleSubmit(e);
            } else {
              e.preventDefault();
              void handleProceedToConfirmStep();
            }
          }}
          className="mt-6 space-y-6"
        >
          {!isGuestTab && isBonusReservation ? (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 leading-relaxed">
              <strong>ميزة العضوية الذهبية:</strong> يمكنك اختيار أي رقم عادي أو ملكي أو مخصص ليُضاف إلى حسابك <strong>مجاناً</strong> (متبقي <strong>{bonusSlotsLeft}</strong> من 3 أرقام). تنتهي هذه الأرقام بنهاية العضوية الذهبية وتتجدد مع تجديدها ولا يمكن تغييرها أو حذفها.
            </div>
          ) : !isGuestTab && accountAlreadyHasLine ? (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
              <strong>تنبيه نظام الرقم الواحد:</strong> الحساب مسموح له برقم واحد فقط. يمكنك البحث واختيار أي رقم جديد الآن، ولكن تفعيله يتطلب دفع رسوم الاشتراك السنوي (<strong>${goldenPriceUsd}/سنة</strong>) ويتم تثبيته مبدئياً لمدة <strong>3 أيام</strong> مع إغلاق وتعليق رقمك السابق لمدة 30 يوماً.
            </div>
          ) : null}

          {/* Step 1A: Country & International Dial Code */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <label className="text-sm font-semibold text-slate-800">
                1. اختر الدولة والمقدمة الدولية
              </label>
              <input
                type="text"
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
                placeholder="ابحث عن دولة أو رمز (+970)..."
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

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="flex items-center gap-2.5 text-sm text-slate-700">
                <span className="text-xl leading-none">{selectedCountry.flag}</span>
                <span className="font-semibold text-slate-900">{selectedCountry.nameAr}</span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>المقدمة الدولية المعتمدة (مع استثناء الصفر)</span>
              </div>
              <span dir="ltr" className="font-mono-num text-base font-bold text-emerald-700">
                {selectedCountry.dialCode}
              </span>
            </div>
          </div>

          {/* Step 1B: Side-by-Side Tabs (Available Numbers | Royal Numbers | Custom Number) */}
          {!isGuestTab && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <label className="text-sm font-semibold text-slate-800">
                  2. اختر الرقم المطلوب من القوائم المتجاورة
                </label>

                <div className="flex items-center gap-2">
                  {/* Side-by-Side Tabs (never labeled "مجاني" vs "مميز", never a dropdown) */}
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                    <button
                      type="button"
                      onClick={() => handleSwitchNumberTab('standard')}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                        numberTab === 'standard'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      أرقام متاحة
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchNumberTab('royal')}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1 ${
                        numberTab === 'royal'
                          ? 'bg-amber-500 text-slate-950 shadow-xs'
                          : 'text-amber-800 hover:bg-amber-50'
                      }`}
                    >
                      <Crown className="w-3.5 h-3.5" />
                      <span>أرقام ملكية</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchNumberTab('custom')}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                        numberTab === 'custom'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      تخصيص رقم
                    </button>
                  </div>

                  {numberTab !== 'custom' && (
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

              {numberTab === 'standard' && (
                <div className="grid sm:grid-cols-3 gap-2.5">
                  {standardNumbers.slice(0, 5).map((item) => {
                    const isSelected = selectedNumber?.normalized === item.normalized;
                    return (
                      <div
                        key={item.normalized}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedNumber(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') setSelectedNumber(item);
                        }}
                        className={`p-3.5 rounded-xl border text-right transition-colors min-h-[78px] flex flex-col justify-between gap-2 cursor-pointer ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-500/30'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5 w-full">
                          <span className="text-[11px] font-bold text-slate-500">
                            رقم دولي متاح
                          </span>
                          {isSelected ? (
                            <Check className="w-4 h-4 shrink-0 text-emerald-600" />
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
                      </div>
                    );
                  })}

                  {/* Always place "اختر رقمك المميز" inside the standard view to switch directly to the Royal tab */}
                  <button
                    type="button"
                    onClick={() => handleSwitchNumberTab('royal')}
                    className="p-3.5 rounded-xl border-2 border-dashed border-amber-400 bg-amber-50/60 hover:bg-amber-100/70 text-right transition-colors min-h-[78px] flex flex-col justify-between gap-1.5 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1.5 w-full">
                      <span className="inline-flex items-center gap-1 text-xs font-extrabold text-amber-900">
                        <Crown className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>اختر رقمك المميز</span>
                      </span>
                      <ArrowRight className="w-4 h-4 text-amber-700 rotate-180 shrink-0" />
                    </div>
                    <span className="text-[11px] font-semibold text-amber-800">
                      انتقل لعرض الأرقام الملكية الثلاثية والرباعية الآن
                    </span>
                  </button>

                  {standardNumbers.slice(5).map((item) => {
                    const isSelected = selectedNumber?.normalized === item.normalized;
                    return (
                      <div
                        key={item.normalized}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedNumber(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') setSelectedNumber(item);
                        }}
                        className={`p-3.5 rounded-xl border text-right transition-colors min-h-[78px] flex flex-col justify-between gap-2 cursor-pointer ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-500/30'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5 w-full">
                          <span className="text-[11px] font-bold text-slate-500">
                            رقم دولي متاح
                          </span>
                          {isSelected ? (
                            <Check className="w-4 h-4 shrink-0 text-emerald-600" />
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
                      </div>
                    );
                  })}
                </div>
              )}

              {numberTab === 'royal' && (
                <div className="grid sm:grid-cols-3 gap-2.5">
                  {royalNumbers.map((item) => {
                    const isSelected = selectedNumber?.normalized === item.normalized;
                    return (
                      <div
                        key={item.normalized}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedNumber(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') setSelectedNumber(item);
                        }}
                        className={`p-3.5 rounded-xl border text-right transition-colors min-h-[82px] flex flex-col justify-between gap-2 cursor-pointer ${
                          isSelected
                            ? 'border-amber-500 bg-amber-50 ring-2 ring-amber-400/35'
                            : 'border-amber-300 bg-amber-50/45 hover:bg-amber-50/80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5 w-full">
                          <span className="text-[11px] font-bold inline-flex items-center gap-1 text-amber-800">
                            <Crown className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>{item.tierLabel}</span>
                          </span>
                          {isSelected && <Check className="w-4 h-4 shrink-0 text-amber-700" />}
                        </div>

                        <span
                          dir="ltr"
                          className="font-mono-num text-sm font-bold tracking-tight block text-left text-amber-950"
                        >
                          {item.formatted}
                        </span>

                        <span className="text-[10px] font-bold text-amber-800">
                          {isBonusReservation
                            ? 'مشمول مجاناً مع العضوية الذهبية'
                            : `عضوية ذهبية ($${goldenPriceUsd}/سنة) · حجز مبدئي 3 أيام`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {numberTab === 'custom' && (
                <div className="space-y-3">
                  {/* Palestine & Country Prefix Quick Chips */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-600 ml-1">
                      مقدمات {selectedCountry.nameAr}:
                    </span>
                    {selectedCountry.mobilePrefixes.map((pref) => (
                      <button
                        key={pref}
                        type="button"
                        onClick={() => setCustomDigits(pref)}
                        className={`px-2 py-1 rounded-lg border text-xs font-mono-num transition-colors ${
                          customDigits.startsWith(pref)
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-bold'
                            : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <span dir="ltr">0{pref}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex items-stretch rounded-xl border border-slate-300 overflow-hidden bg-white focus-within:ring-2 focus-within:ring-emerald-600/20 focus-within:border-emerald-600">
                    <input
                      type="tel"
                      inputMode="numeric"
                      dir="ltr"
                      maxLength={12}
                      value={customDigits}
                      onChange={(e) => setCustomDigits(normalizeSubscriberForCountry(e.target.value))}
                      placeholder={`${selectedCountry.mobilePrefixes[0] || '599'}151222`}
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

                  {customGoldenAnalysis?.isGolden && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 flex items-center gap-2 text-xs text-amber-950 font-bold">
                      <Crown className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        {isBonusReservation
                          ? `تم تمييز هذا الرقم كـ «${customGoldenAnalysis.reasonLabel}» — مشمول مجاناً مع عضويتك الذهبية.`
                          : `تم تمييز هذا الرقم كـ «${customGoldenAnalysis.reasonLabel}» — يتطلب تأكيد العضوية الذهبية ($${goldenPriceUsd}/سنة) مع تثبيت مبدئي 3 أيام.`}
                      </span>
                    </div>
                  )}

                  <div className="text-xs min-h-[18px]">
                    {customCheck.checking && (
                      <span className="text-slate-500">جاري التحقق من توفر الرقم...</span>
                    )}
                    {!customCheck.checking && customCheck.available === true && (
                      <span className="text-emerald-700 font-medium">
                        متاح للاختيار:{' '}
                        <span dir="ltr" className="font-mono-num">
                          {customCheck.formatted}
                        </span>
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
          )}

          {isGuestTab && (
            <div className="pt-2 border-t border-slate-100">
              <label className="block text-sm font-medium text-slate-700 mb-1.5">
                الاسم الظاهر للمتصلين
              </label>
              <input
                type="text"
                maxLength={32}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="مثال: أحمد · فلسطين"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>
          )}

          {error && <p className="text-sm text-rose-600 font-medium">{error}</p>}

          {/* Selected Preview + Next Button */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
            {!isGuestTab ? (
              <div>
                <span className="text-xs text-slate-500 block">الرقم المحدد حالياً</span>
                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                  <span
                    dir="ltr"
                    className="font-mono-num text-lg font-bold text-slate-900 inline-block"
                  >
                    {previewFormatted}
                  </span>
                  {selectedGoldenInfo && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold">
                      <Crown className="w-3 h-3 text-amber-600" />
                      <span>{selectedGoldenInfo.reasonLabel}</span>
                    </span>
                  )}
                </div>
                <span className="text-xs text-slate-500">· {selectedCountry.nameAr}</span>
              </div>
            ) : (
              <div className="text-xs text-slate-500">
                سيتم إنشاء رقم تجريبي فوري بمقدمة {selectedCountry.dialCode}
              </div>
            )}

            <button
              type="submit"
              disabled={
                submitting ||
                (!isGuestTab &&
                  (!activeSubscriberDigits ||
                    activeSubscriberDigits.length < 6 ||
                    (numberTab === 'custom' && customCheck.available === false)))
              }
              className="h-12 px-7 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              {isGuestTab ? (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>{submitting ? 'جاري الحفظ...' : 'تفعيل الخط التجريبي'}</span>
                </>
              ) : (
                <>
                  <span>التالي: تأكيد وتثبيت الرقم</span>
                  <ArrowRight className="w-4 h-4 rotate-180" />
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
