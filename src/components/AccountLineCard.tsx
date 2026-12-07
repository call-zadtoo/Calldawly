import { Check, Copy, Link2, LogOut, PhoneCall, Radio } from 'lucide-react';
import { useState } from 'react';
import { getCountryByCode } from '../data/countries.ts';
import type { WsConnectionStatus } from '../hooks/useWebRtcPhone.ts';
import type { UserLineAccount } from '../types.ts';

interface AccountLineCardProps {
  account: UserLineAccount;
  wsStatus: WsConnectionStatus;
  onEchoTest: () => void;
  onReleaseLine: () => Promise<void>;
}

export function AccountLineCard({
  account,
  wsStatus,
  onEchoTest,
  onReleaseLine,
}: AccountLineCardProps) {
  const [copiedType, setCopiedType] = useState<'number' | 'link' | null>(null);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [releasing, setReleasing] = useState(false);

  const country = getCountryByCode(account.countryCode);

  const handleCopy = async (kind: 'number' | 'link') => {
    const text =
      kind === 'number'
        ? account.formatted
        : `${window.location.origin}/?call=${encodeURIComponent(account.normalized)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 2200);
    } catch {
      // ignore clipboard fallback
    }
  };

  const handleConfirmRelease = async () => {
    setReleasing(true);
    await onReleaseLine();
    setReleasing(false);
    setConfirmRelease(false);
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>حساب خطك الدولي الدائم</span>
            <span aria-hidden="true">·</span>
            <span>{account.displayName}</span>
            {account.hasPin && (
              <>
                <span aria-hidden="true">·</span>
                <span>محمي برمز استرداد</span>
              </>
            )}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            {country && (
              <span className="text-2xl leading-none" aria-hidden="true">
                {country.flag}
              </span>
            )}
            <span
              dir="ltr"
              className="font-mono-num text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight"
            >
              {account.formatted}
            </span>
          </div>

          <div className="mt-2 flex items-center gap-2 text-xs">
            <Radio
              className={`w-3.5 h-3.5 ${
                wsStatus === 'connected'
                  ? 'text-emerald-600'
                  : wsStatus === 'connecting'
                    ? 'text-amber-600'
                    : 'text-slate-400'
              }`}
            />
            <span
              className={
                wsStatus === 'connected'
                  ? 'text-emerald-700 font-medium'
                  : 'text-slate-600'
              }
            >
              {wsStatus === 'connected'
                ? 'متصل بالشبكة وجاهز لاستقبال المكالمات'
                : wsStatus === 'connecting'
                  ? 'جاري الاتصال بالشبكة...'
                  : 'غير متصل بالشبكة'}
            </span>
            {country && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="text-slate-500">
                  {country.nameAr} ({country.dialCode})
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopy('number')}
            className="h-10 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copiedType === 'number' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-emerald-700">تم نسخ الرقم</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ الرقم</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleCopy('link')}
            className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copiedType === 'link' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>تم نسخ الرابط</span>
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5" />
                <span>نسخ رابط الاتصال بي</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="pt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500 leading-relaxed max-w-md">
          شارك رقمك أو رابط الاتصال المباشر مع أي شخص حول العالم ليطلبك فوراً على شاشة الموبايل.
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onEchoTest}
            className="h-9 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <PhoneCall className="w-3.5 h-3.5 text-emerald-600" />
            <span>اختبار الصوت والميكروفون</span>
          </button>

          {!confirmRelease ? (
            <button
              type="button"
              onClick={() => setConfirmRelease(true)}
              className="h-9 px-3 rounded-lg text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تغيير الرقم</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={releasing}
                onClick={() => void handleConfirmRelease()}
                className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold whitespace-nowrap"
              >
                {releasing ? 'جاري الإلغاء...' : 'تأكيد تحرير الرقم'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmRelease(false)}
                className="h-9 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                تراجع
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
