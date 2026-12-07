import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Volume2 } from 'lucide-react';
import {
  ECHO_TEST_FORMATTED,
  ECHO_TEST_NUMBER,
  getCountryByCode,
} from '../data/countries.ts';
import type { CallHistoryEntry, DirectoryEntry } from '../types.ts';

interface DirectoryAndHistoryPanelProps {
  myNormalized?: string;
  directory: DirectoryEntry[];
  history: CallHistoryEntry[];
  onCallNumber: (normalized: string) => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function DirectoryAndHistoryPanel({
  myNormalized,
  directory,
  history,
  onCallNumber,
}: DirectoryAndHistoryPanelProps) {
  const others = directory.filter((d) => d.normalized !== myNormalized);

  return (
    <div className="grid md:grid-cols-2 gap-6">
      {/* Online Directory */}
      <section
        id="directory"
        className="bg-white border border-slate-200 rounded-2xl p-6"
      >
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              المتصلون على الشبكة الآن
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              اضغط للاتصال المباشر بأي خط متاح
            </p>
          </div>
          <span className="font-mono-num text-xs font-semibold text-emerald-700">
            {others.length} متاح
          </span>
        </div>

        <div className="mt-4 space-y-2.5">
          {/* Audio Echo Check Utility */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Volume2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="truncate">مركز اختبار الصوت الدولي</span>
              </div>
              <div dir="ltr" className="font-mono-num text-xs text-slate-500 mt-0.5 text-left">
                {ECHO_TEST_FORMATTED}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onCallNumber(ECHO_TEST_NUMBER)}
              className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>اتصال</span>
            </button>
          </div>

          {others.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 leading-relaxed">
              لا توجد خطوط أخرى متصلة حالياً. افتح نافذة ثانية لاختبار مكالمة بين رقمين، أو شارك رقمك مع صديق.
            </div>
          ) : (
            others.map((entry) => {
              const country = getCountryByCode(entry.countryCode);
              return (
                <div
                  key={entry.normalized}
                  className="p-3.5 rounded-xl border border-slate-200 hover:border-slate-300 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      {country && <span className="shrink-0">{country.flag}</span>}
                      <span className="truncate">{entry.displayName}</span>
                    </div>
                    <div
                      dir="ltr"
                      className="font-mono-num text-xs text-slate-500 mt-0.5 text-left"
                    >
                      {entry.formatted}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onCallNumber(entry.normalized)}
                    className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>اتصال</span>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Call History */}
      <section
        id="history"
        className="bg-white border border-slate-200 rounded-2xl p-6"
      >
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">سجل المكالمات</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              المكالمات الصادرة والواردة خلال جلستك
            </p>
          </div>
          <span className="font-mono-num text-xs text-slate-500">
            {history.length}
          </span>
        </div>

        <div className="mt-4 space-y-2.5">
          {history.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              ستظهر هنا تفاصيل مكالماتك ومدتها فور إجراء أو استقبال أول مكالمة.
            </div>
          ) : (
            history.slice(0, 6).map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-xl border border-slate-100 hover:bg-slate-50 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.status === 'missed' || item.status === 'declined' ? (
                    <PhoneMissed className="w-4 h-4 text-rose-600 shrink-0" />
                  ) : item.direction === 'incoming' ? (
                    <PhoneIncoming className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <PhoneOutgoing className="w-4 h-4 text-sky-600 shrink-0" />
                  )}

                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {item.peerName}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span dir="ltr" className="font-mono-num">
                        {item.peerFormatted}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {item.status === 'answered'
                          ? formatDuration(item.durationSeconds)
                          : item.status === 'declined'
                            ? 'مرفوضة'
                            : item.status === 'unavailable'
                              ? 'غير متاح'
                              : 'فائتة'}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onCallNumber(item.peerNormalized)}
                  className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-white text-xs font-medium text-slate-700 shrink-0 whitespace-nowrap"
                >
                  إعادة اتصال
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
