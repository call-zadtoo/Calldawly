import { Lock, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Volume2 } from 'lucide-react';
import {
  ECHO_TEST_FORMATTED,
  ECHO_TEST_NUMBER,
} from '../data/countries.ts';
import type { CallHistoryEntry } from '../types.ts';

interface DirectoryAndHistoryPanelProps {
  liveOnlineCount: number;
  history: CallHistoryEntry[];
  onCallNumber: (normalized: string) => void;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function DirectoryAndHistoryPanel({
  liveOnlineCount,
  history,
  onCallNumber,
}: DirectoryAndHistoryPanelProps) {
  return (
    <div className="grid md:grid-cols-2 gap-6">
      {/* Privacy-Protected Network & Audio Echo Test */}
      <section
        id="directory"
        className="bg-white border border-slate-200 rounded-2xl p-6"
      >
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              الشبكة واختبار جودة الصوت
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              خصوصية تامة: لا تظهر أرقام أو مراسلات الأعضاء للآخرين
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono-num text-xs font-semibold text-emerald-700">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>{liveOnlineCount} متصل الآن</span>
          </span>
        </div>

        <div className="mt-4 space-y-3">
          {/* Audio Echo Check Utility */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Volume2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="truncate">مركز اختبار الصوت الدولي HD</span>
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

          <div className="p-4 rounded-xl bg-slate-50/60 border border-slate-200/60 flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed">
            <Lock className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              للحفاظ على سرية الأعضاء، جميع المكالمات والمراسلات محمية ومعزولة ولا يُعرض دليلك أو رقمك للعامة. يمكنك التواصل مع أي رقم تعرفه أو عبر رابط الاتصال المباشر.
            </span>
          </div>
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
              المكالمات الصادرة والواردة الخاصة بحسابك فقط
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
