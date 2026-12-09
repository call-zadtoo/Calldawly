import { CheckCircle2, Monitor, Share, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

function AndroidLogoIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M17.523 15.3414c-.5511 0-.9993-.4486-.9993-.9997s.4482-.9993.9993-.9993c.5511 0 .9993.4482.9993.9993.0001.5511-.4482.9997-.9993.9997m-11.046 0c-.5511 0-.9993-.4486-.9993-.9997s.4482-.9993.9993-.9993c.5511 0 .9993.4482.9993.9993 0 .5511-.4482.9997-.9993.9997m11.4045-6.02l1.9973-3.4592a.416.416 0 00-.1521-.5676.416.416 0 00-.5676.1521l-2.0223 3.503C15.5902 8.2439 13.8533 7.8508 12 7.8508s-3.5902.3931-5.1367 1.0989L4.841 5.4467a.4161.4161 0 00-.5677-.1521.4157.4157 0 00-.1521.5676l1.9973 3.4592C2.6889 11.1867.3432 14.6589 0 18.761h24c-.3435-4.1021-2.6892-7.5743-6.1185-9.4396" />
    </svg>
  );
}

function AppleLogoIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
    </svg>
  );
}

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guidePlatform, setGuidePlatform] = useState<'android' | 'apple' | null>(null);

  const handleInstallClick = async (target: 'android' | 'apple') => {
    if (isInstallable && (target === 'android' || !isIOS)) {
      const accepted = await install();
      if (accepted) return;
    }
    setGuidePlatform(target);
  };

  return (
    <>
      <div className="flex items-center gap-1 shrink-0">
        {/* Android Install Button (Calm soft emerald-mint) */}
        <button
          type="button"
          onClick={() => void handleInstallClick('android')}
          title="تثبيت التطبيق على أجهزة Android"
          aria-label="تثبيت التطبيق على أجهزة Android"
          className="h-8 w-8 rounded-lg bg-emerald-50 hover:bg-emerald-100/90 border border-emerald-200/80 text-emerald-700 inline-flex items-center justify-center transition-colors shrink-0"
        >
          <AndroidLogoIcon className="w-4 h-4" />
        </button>

        {/* Apple / iPhone Install Button (Calm soft sky-slate) */}
        <button
          type="button"
          onClick={() => void handleInstallClick('apple')}
          title="تثبيت التطبيق على أجهزة Apple / iPhone"
          aria-label="تثبيت التطبيق على أجهزة Apple / iPhone"
          className="h-8 w-8 rounded-lg bg-sky-50 hover:bg-sky-100/90 border border-sky-200/80 text-slate-700 inline-flex items-center justify-center transition-colors shrink-0"
        >
          <AppleLogoIcon className="w-4 h-4" />
        </button>
      </div>

      {guidePlatform && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {guidePlatform === 'android' ? (
                  <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                    <AndroidLogoIcon className="w-4 h-4" />
                  </span>
                ) : (
                  <span className="w-8 h-8 rounded-lg bg-sky-50 border border-sky-200 text-slate-700 flex items-center justify-center shrink-0">
                    <AppleLogoIcon className="w-4 h-4" />
                  </span>
                )}
                <h3 className="text-base font-bold text-slate-900">
                  {guidePlatform === 'android'
                    ? 'تثبيت تطبيق زاد (ZADTOO) على Android'
                    : 'تثبيت تطبيق زاد (ZADTOO) على iPhone / Apple'}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setGuidePlatform(null)}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInstalled && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>التطبيق مثبّت حالياً ويعمل بوضع التطبيق المستقل على جهازك.</span>
              </div>
            )}

            <div className="space-y-3.5">
              {guidePlatform === 'apple' ? (
                <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200/80 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <AppleLogoIcon className="w-4 h-4 text-slate-700" />
                    <span>خطوات التثبيت على iPhone / iPad (Safari)</span>
                  </div>
                  <ol className="text-xs text-slate-700 space-y-1.5 leading-relaxed list-decimal pr-4">
                    <li>
                      اضغط زر المشاركة <Share className="w-3.5 h-3.5 inline text-slate-900 mx-0.5" /> أسفل متصفح Safari.
                    </li>
                    <li>
                      اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong> ثم اضغط <strong>إضافة</strong>.
                    </li>
                    <li>سيظهر التطبيق كأيقونة على شاشة هاتفك ويفتح مباشرة على شكل الموبايل.</li>
                  </ol>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <AndroidLogoIcon className="w-4 h-4 text-emerald-700" />
                    <span>خطوات التثبيت على Android (Chrome)</span>
                  </div>
                  <ol className="text-xs text-slate-700 space-y-1.5 leading-relaxed list-decimal pr-4">
                    <li>من قائمة المتصفح بالأعلى (⋮)، اختر <strong>تثبيت التطبيق</strong> أو <strong>إضافة إلى الشاشة الرئيسية</strong>.</li>
                    <li>اضغط <strong>تثبيت</strong> وسيظهر تطبيق زاد (ZADTOO) مباشرة على شاشة موبايلك.</li>
                  </ol>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <Monitor className="w-4 h-4 text-slate-600" />
                  <span>على الكمبيوتر (سطح المكتب)</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  اضغط أيقونة التثبيت في شريط العنوان أعلى المتصفح أو من القائمة اختر <strong>تثبيت التطبيق</strong>.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setGuidePlatform(null)}
              className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </>
  );
}
