import {
  Building2,
  Check,
  Clock,
  Coins,
  Copy,
  Crown,
  KeyRound,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { PaymentMethodId, PaymentMethodsConfig } from '../types.ts';
import { derivePinCredentials, isValidFourDigitPin } from '../utils/pinCrypto.ts';

interface GoldenCheckoutModalProps {
  open: boolean;
  targetNumberFormatted: string;
  targetNormalized: string;
  displayName: string;
  reasonLabel?: string;
  replacesNormalized?: string;
  pendingCountryCode?: string;
  pendingDialCode?: string;
  pendingPinLookupProof?: string;
  pendingPinLockProof?: string;
  pendingPinVerifyHash?: string;
  accountAuthMode?: 'google' | 'pin';
  paymentConfig: PaymentMethodsConfig;
  onClose: () => void;
  onSubmitRequest: (params: {
    normalized: string;
    formatted: string;
    displayName: string;
    paymentMethod: PaymentMethodId;
    paymentRef: string;
    amountUsd: number;
    replacesNormalized?: string;
    pendingCountryCode?: string;
    pendingDialCode?: string;
    pendingPinLookupProof?: string;
    pendingPinLockProof?: string;
    pendingPinVerifyHash?: string;
  }) => Promise<string>;
}

const PAYMENT_OPTIONS: Array<{
  id: PaymentMethodId;
  label: string;
  icon: typeof Smartphone;
}> = [
  { id: 'instapay', label: 'إنستا باي (InstaPay)', icon: Smartphone },
  { id: 'wallet', label: 'المحافظ الإلكترونية', icon: Wallet },
  { id: 'usdt', label: 'USDT (عملات رقمية)', icon: Coins },
  { id: 'bank', label: 'تحويل بنكي', icon: Building2 },
];

export function GoldenCheckoutModal({
  open,
  targetNumberFormatted,
  targetNormalized,
  displayName,
  reasonLabel = 'تفعيل العضوية الذهبية السنوية',
  replacesNormalized,
  pendingCountryCode,
  pendingDialCode,
  pendingPinLookupProof,
  pendingPinLockProof,
  pendingPinVerifyHash,
  accountAuthMode,
  paymentConfig,
  onClose,
  onSubmitRequest,
}: GoldenCheckoutModalProps) {
  const [method, setMethod] = useState<PaymentMethodId>('instapay');
  const [paymentRef, setPaymentRef] = useState('');
  const [switchPin4, setSwitchPin4] = useState('');
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const needsSwitchPinPrompt = Boolean(
    replacesNormalized && accountAuthMode === 'pin' && !pendingPinVerifyHash
  );

  const activeAccountDetails =
    method === 'instapay'
      ? paymentConfig.instapay
      : method === 'wallet'
        ? paymentConfig.wallet
        : method === 'usdt'
          ? paymentConfig.usdt
          : paymentConfig.bank;

  const handleCopyAddress = async () => {
    try {
      await navigator.clipboard.writeText(activeAccountDetails);
      setCopiedAddr(true);
      window.setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let resolvedLookup = pendingPinLookupProof;
    let resolvedLock = pendingPinLockProof;
    let resolvedVerify = pendingPinVerifyHash;

    if (needsSwitchPinPrompt) {
      if (!isValidFourDigitPin(switchPin4)) {
        setError('أدخل الأرقام السرية الأربعة (4 أرقام) للخط لتثبيت الرقم الجديد.');
        return;
      }
      const derived = await derivePinCredentials(targetNormalized, switchPin4);
      resolvedLookup = derived.lookupProof;
      resolvedLock = derived.lockProof;
      resolvedVerify = derived.verifyHash;
    }

    setSubmitting(true);
    try {
      const id = await onSubmitRequest({
        normalized: targetNormalized,
        formatted: targetNumberFormatted,
        displayName: displayName || 'مستخدم زاد',
        paymentMethod: method,
        paymentRef,
        amountUsd: paymentConfig.goldenPriceUsd,
        replacesNormalized,
        pendingCountryCode,
        pendingDialCode,
        pendingPinLookupProof: resolvedLookup,
        pendingPinLockProof: resolvedLock,
        pendingPinVerifyHash: resolvedVerify,
      });
      setSubmittedId(id);
      setPaymentRef('');
      setSwitchPin4('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الطلب.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white border border-amber-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-gradient-to-l from-amber-500/15 via-amber-50 to-white border-b border-amber-200/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                تأكيد العضوية الذهبية وتثبيت الرقم
              </h3>
              <p className="text-xs text-amber-800 font-semibold">
                {reasonLabel} · {paymentConfig.goldenPriceUsd} دولار سنوياً
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          <div className="p-3.5 rounded-xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] text-slate-400 block">
                {replacesNormalized ? 'الرقم الجديد المطلوب تفعيله' : 'الرقم المطلوب تفعيله'}
              </span>
              <span dir="ltr" className="font-mono-num text-lg font-bold text-amber-300">
                {targetNumberFormatted}
              </span>
            </div>
            <div className="text-left">
              <span className="text-[11px] text-slate-400 block">الاشتراك السنوي</span>
              <span dir="ltr" className="font-mono-num text-lg font-extrabold text-white">
                ${paymentConfig.goldenPriceUsd} / سنة
              </span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950 leading-relaxed">
            <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>تنبيه الحجز المبدئي (3 أيام):</strong> يظل هذا الرقم مثبتاً باسمك مبدئياً لمدة{' '}
              <strong>3 أيام</strong> فقط بانتظار تأكيد الدفع؛ وإذا مضت المهلة دون تأكيد يسقط الحجز تلقائياً ويعود متاحاً للجميع.
              {replacesNormalized && (
                <span className="block mt-1 text-amber-900">
                  عند اعتماد الدفع وتفعيل الرقم الجديد، يبقى رقمك القديم مغلقاً ومعلقاً في حسابك لمدة 30 يوماً قبل تحريره.
                </span>
              )}
            </div>
          </div>

          {submittedId ? (
            <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto">
                <Check className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-emerald-950">
                تم إرسال طلب الدفع والتثبيت بنجاح
              </h4>
              <p className="text-xs text-emerald-800 leading-relaxed">
                رقم المرجع الخاص بطلبك:{' '}
                <span dir="ltr" className="font-mono-num font-bold">
                  {submittedId}
                </span>
                . سيقوم المشرف بمراجعة التحويل وتفعيل العضوية الذهبية لرقمك لمدة سنة كاملة.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                إغلاق
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-2">
                  1. اختر وسيلة الدفع المتاحة
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = method === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMethod(opt.id)}
                        className={`p-3 rounded-xl border text-right flex items-center gap-2 transition-colors ${
                          active
                            ? 'border-amber-500 bg-amber-50 text-slate-900 font-bold'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-amber-600' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-xs truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    بيانات التحويل المختارة:
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyAddress()}
                    className="h-7 px-2.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1"
                  >
                    {copiedAddr ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>نسخ</span>
                      </>
                    )}
                  </button>
                </div>
                <div
                  dir="ltr"
                  className="p-2.5 rounded-lg bg-white border border-slate-200 font-mono-num text-xs text-slate-900 text-left break-all select-all"
                >
                  {activeAccountDetails}
                </div>
                {paymentConfig.notes && (
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {paymentConfig.notes}
                  </p>
                )}
              </div>

              {needsSwitchPinPrompt && (
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800 mb-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                    <span>تأكيد الأرقام الـ 4 السرية لتشغيل الرقم الجديد بعد الدفع</span>
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="\d{4}"
                    maxLength={4}
                    dir="ltr"
                    value={switchPin4}
                    onChange={(e) => setSwitchPin4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white font-mono-num text-lg tracking-[0.4em] text-center text-slate-900 focus:outline-none focus:border-amber-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  2. رقم مرجع التحويل أو اسم المحوّل
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="مثال: رقم العملية أو المعرّف أو اسم المرسل"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-amber-500"
                />
              </div>

              {error && <p className="text-xs text-rose-600 font-semibold">{error}</p>}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    paymentRef.trim().length < 2 ||
                    (needsSwitchPinPrompt && switchPin4.length !== 4)
                  }
                  className="h-10 px-5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Crown className="w-4 h-4" />
                  <span>{submitting ? 'جاري الإرسال...' : 'تأكيد إرسال طلب الدفع'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
