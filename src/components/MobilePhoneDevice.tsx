import {
  BatteryMedium,
  Clock,
  Delete,
  Grid,
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  Signal,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  COUNTRIES,
  ECHO_TEST_FORMATTED,
  ECHO_TEST_NUMBER,
  detectCountryFromDigits,
  formatInternationalNumber,
  getCountryByCode,
  normalizePhoneDigits,
} from '../data/countries.ts';
import type { WsConnectionStatus } from '../hooks/useWebRtcPhone.ts';
import type {
  ActiveCallInfo,
  CallHistoryEntry,
  CallPhase,
  DirectoryEntry,
  UserLineAccount,
} from '../types.ts';
import { soundEngine } from '../utils/soundEngine.ts';

interface MobilePhoneDeviceProps {
  account: UserLineAccount | null;
  wsStatus: WsConnectionStatus;
  callPhase: CallPhase;
  activeCall: ActiveCallInfo | null;
  callSeconds: number;
  isMuted: boolean;
  isSpeakerOn: boolean;
  audioLevel: number;
  dialInput: string;
  onDialInputChange: (val: string) => void;
  directory: DirectoryEntry[];
  history: CallHistoryEntry[];
  onStartCall: (target: string) => void;
  onAcceptCall: () => void;
  onRejectCall: () => void;
  onHangupCall: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onSendDtmf: (digit: string) => void;
}

const KEYPAD_KEYS: Array<{ digit: string; letters: string }> = [
  { digit: '1', letters: '' },
  { digit: '2', letters: 'ABC' },
  { digit: '3', letters: 'DEF' },
  { digit: '4', letters: 'GHI' },
  { digit: '5', letters: 'JKL' },
  { digit: '6', letters: 'MNO' },
  { digit: '7', letters: 'PQRS' },
  { digit: '8', letters: 'TUV' },
  { digit: '9', letters: 'WXYZ' },
  { digit: '*', letters: '' },
  { digit: '0', letters: '+' },
  { digit: '#', letters: '' },
];

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function MobilePhoneDevice({
  account,
  wsStatus,
  callPhase,
  activeCall,
  callSeconds,
  isMuted,
  isSpeakerOn,
  audioLevel,
  dialInput,
  onDialInputChange,
  directory,
  history,
  onStartCall,
  onAcceptCall,
  onRejectCall,
  onHangupCall,
  onToggleMute,
  onToggleSpeaker,
  onSendDtmf,
}: MobilePhoneDeviceProps) {
  const [phoneTab, setPhoneTab] = useState<'keypad' | 'contacts' | 'recents'>('keypad');
  const [showInCallKeypad, setShowInCallKeypad] = useState(true);
  const [inCallDtmfBuffer, setInCallDtmfBuffer] = useState('');
  const [ringSilenced, setRingSilenced] = useState(false);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
      );
    }, 15000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (callPhase === 'idle') {
      setInCallDtmfBuffer('');
      setRingSilenced(false);
      soundEngine.setRingMuted(false);
    }
  }, [callPhase]);

  const detectedCountry = detectCountryFromDigits(dialInput);
  const formattedDialDisplay = dialInput
    ? formatInternationalNumber(dialInput)
    : '';

  const handleDialKey = (key: string) => {
    soundEngine.playDtmf(key);
    if (key === '*' || key === '#') return;
    if (dialInput.length >= 15) return;
    onDialInputChange(dialInput + key);
  };

  const handleBackspace = () => {
    if (!dialInput) return;
    onDialInputChange(dialInput.slice(0, -1));
  };

  const handlePrefixSelect = (dialDigits: string) => {
    soundEngine.playDtmf(dialDigits[0] || '1');
    onDialInputChange(dialDigits);
  };

  const otherOnlineUsers = directory.filter(
    (d) => d.normalized !== account?.normalized
  );

  const peerCountry = activeCall
    ? getCountryByCode(activeCall.peerCountryCode)
    : undefined;

  return (
    <div className="flex flex-col items-center">
      {/* Realistic Smartphone Outer Chassis */}
      <div className="relative w-full max-w-[380px] rounded-[48px] bg-slate-900 p-[11px] shadow-[0_24px_60px_-15px_rgba(15,23,42,0.35)] border border-slate-700/80 select-none">
        {/* Side Hardware Buttons */}
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -right-[4px] top-28 w-[3px] h-14 rounded-r bg-slate-700"
        />
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -left-[4px] top-24 w-[3px] h-10 rounded-l bg-slate-700"
        />
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -left-[4px] top-36 w-[3px] h-10 rounded-l bg-slate-700"
        />

        {/* Inner Mobile Screen */}
        <div className="relative rounded-[38px] overflow-hidden bg-slate-950 text-white min-h-[690px] flex flex-col justify-between border border-slate-800">
          {/* Top Status Bar & Dynamic Speaker Cutout */}
          <div className="px-6 pt-3 pb-2 flex items-center justify-between text-[11px] font-medium text-slate-300 z-20">
            <span dir="ltr" className="font-mono-num">
              {clockText}
            </span>

            {/* Phone Speaker / Camera Island */}
            <div className="h-6 w-28 rounded-full bg-black border border-slate-800/90 flex items-center justify-center gap-2 px-3">
              <span className="w-8 h-1 rounded-full bg-slate-800" />
              <span className="w-2 h-2 rounded-full bg-slate-800 border border-slate-700" />
            </div>

            <div className="flex items-center gap-1.5">
              <Signal
                className={`w-3.5 h-3.5 ${
                  wsStatus === 'connected' ? 'text-emerald-400' : 'text-slate-500'
                }`}
              />
              <BatteryMedium className="w-4 h-4 text-slate-300" />
            </div>
          </div>

          {/* Active User Line Banner inside Mobile */}
          <div className="px-5 py-1.5 bg-slate-900/80 border-y border-slate-800/80 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">خطك:</span>
            {account ? (
              <span dir="ltr" className="font-mono-num font-semibold text-emerald-400">
                {account.formatted}
              </span>
            ) : (
              <span className="text-amber-300">اختر رقمك الدائم من اللوحة</span>
            )}
          </div>

          {/* ================= SCREEN 1: INCOMING CALL ================= */}
          {callPhase === 'incoming' && activeCall && (
            <div className="flex-1 flex flex-col justify-between px-6 py-7 bg-gradient-to-b from-slate-900 via-slate-950 to-slate-950">
              <div className="text-center space-y-3 pt-4">
                <div className="relative w-24 h-24 mx-auto flex items-center justify-center">
                  <span className="absolute inset-0 rounded-full border-2 border-emerald-500/40 animate-ring-ripple" />
                  <span className="absolute inset-0 rounded-full border-2 border-emerald-400/30 animate-ring-ripple-delay" />
                  <div className="w-20 h-20 rounded-full bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-3xl">
                    {peerCountry ? peerCountry.flag : <PhoneIncoming className="w-8 h-8 text-emerald-400" />}
                  </div>
                </div>

                <p className="text-xs font-semibold text-emerald-400">
                  مكالمة دولية واردة...
                </p>
                <h3 className="text-xl font-bold text-white">
                  {activeCall.peerName}
                </h3>
                <p
                  dir="ltr"
                  className="font-mono-num text-2xl font-bold text-white tracking-tight pt-1"
                >
                  {activeCall.peerFormatted}
                </p>
                {peerCountry && (
                  <p className="text-xs text-slate-400">
                    {peerCountry.nameAr} · {peerCountry.dialCode}
                  </p>
                )}
              </div>

              {/* Mobile Numeric Preview on Incoming Call */}
              <div className="my-4 bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5">
                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2.5">
                  <span>لوحة الموبايل</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !ringSilenced;
                      setRingSilenced(next);
                      soundEngine.setRingMuted(next);
                    }}
                    className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                  >
                    {ringSilenced ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                        <span>صامت</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>كتم الرنين</span>
                      </>
                    )}
                  </button>
                </div>
                <div dir="ltr" className="grid grid-cols-3 gap-2 opacity-60">
                  {KEYPAD_KEYS.map((k) => (
                    <div
                      key={k.digit}
                      className="h-9 rounded-lg bg-slate-800/80 flex items-center justify-center font-mono-num text-sm font-semibold text-slate-200"
                    >
                      {k.digit}
                    </div>
                  ))}
                </div>
              </div>

              {/* Accept / Decline Mobile Buttons */}
              <div className="flex items-center justify-around pb-4 pt-2">
                <button
                  type="button"
                  onClick={onRejectCall}
                  className="flex flex-col items-center gap-2 group"
                >
                  <span className="w-16 h-16 rounded-full bg-rose-600 group-hover:bg-rose-500 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-rose-950/50">
                    <PhoneOff className="w-7 h-7 text-white" />
                  </span>
                  <span className="text-xs font-semibold text-rose-300">رفض</span>
                </button>

                <button
                  type="button"
                  onClick={onAcceptCall}
                  className="flex flex-col items-center gap-2 group"
                >
                  <span className="w-16 h-16 rounded-full bg-emerald-600 group-hover:bg-emerald-500 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-emerald-950/50">
                    <Phone className="w-7 h-7 text-white" />
                  </span>
                  <span className="text-xs font-semibold text-emerald-300">قبول والرد</span>
                </button>
              </div>
            </div>
          )}

          {/* ================= SCREEN 2: OUTGOING / ACTIVE / ENDED CALL ================= */}
          {(callPhase === 'ringing_out' ||
            callPhase === 'connected' ||
            callPhase === 'ended') &&
            activeCall && (
              <div className="flex-1 flex flex-col justify-between px-5 py-5 bg-gradient-to-b from-slate-900 to-slate-950">
                {/* Callee Header & Mobile Number */}
                <div className="text-center space-y-1.5 pt-1">
                  <div className="flex items-center justify-center gap-2 text-xs text-slate-400">
                    {activeCall.isEchoTest ? (
                      <span>اختبار جودة الصوت والميكروفون</span>
                    ) : peerCountry ? (
                      <>
                        <span>{peerCountry.flag}</span>
                        <span>{peerCountry.nameAr}</span>
                      </>
                    ) : (
                      <span>مكالمة دولية عبر الإنترنت</span>
                    )}
                  </div>

                  <h3 className="text-lg font-bold text-white">
                    {activeCall.peerName}
                  </h3>

                  <p
                    dir="ltr"
                    className="font-mono-num text-2xl font-bold text-white tracking-tight"
                  >
                    {activeCall.peerFormatted}
                  </p>

                  <p
                    className={`text-xs font-semibold pt-0.5 ${
                      callPhase === 'connected'
                        ? 'text-emerald-400 font-mono-num'
                        : callPhase === 'ended'
                          ? 'text-rose-400'
                          : 'text-amber-300'
                    }`}
                  >
                    {callPhase === 'connected'
                      ? formatDuration(callSeconds)
                      : callPhase === 'ended'
                        ? activeCall.endReason || 'انتهت المكالمة'
                        : 'جاري الرنين...'}
                  </p>

                  {/* Real Microphone Audio Meter */}
                  {callPhase === 'connected' && (
                    <div className="flex items-center justify-center gap-1 h-5 pt-1">
                      {[0.35, 0.65, 1, 0.85, 0.55, 0.9, 0.45].map((mult, idx) => {
                        const heightPx = Math.max(
                          4,
                          Math.min(18, Math.round((audioLevel / 100) * 18 * mult) + 4)
                        );
                        return (
                          <span
                            key={idx}
                            style={{ height: `${isMuted ? 4 : heightPx}px` }}
                            className={`w-1 rounded-full transition-all duration-100 ${
                              isMuted ? 'bg-slate-700' : 'bg-emerald-400'
                            }`}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Interactive Mobile Keypad During Call */}
                {showInCallKeypad && callPhase !== 'ended' && (
                  <div className="my-2">
                    {inCallDtmfBuffer && (
                      <div
                        dir="ltr"
                        className="text-center font-mono-num text-sm text-emerald-300 mb-1.5 tracking-widest truncate"
                      >
                        {inCallDtmfBuffer}
                      </div>
                    )}
                    <div dir="ltr" className="grid grid-cols-3 gap-2.5 max-w-[260px] mx-auto">
                      {KEYPAD_KEYS.map((item) => (
                        <button
                          key={item.digit}
                          type="button"
                          onClick={() => {
                            onSendDtmf(item.digit);
                            setInCallDtmfBuffer((prev) => (prev + item.digit).slice(-16));
                          }}
                          className="keypad-btn h-14 rounded-2xl bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700/70 flex flex-col items-center justify-center"
                        >
                          <span className="font-mono-num text-xl font-semibold text-white leading-none">
                            {item.digit}
                          </span>
                          {item.letters && (
                            <span className="text-[9px] text-slate-400 tracking-wider mt-0.5">
                              {item.letters}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Call Controls & Hangup */}
                <div className="space-y-4 pb-2">
                  <div className="grid grid-cols-3 gap-3 max-w-[260px] mx-auto">
                    <button
                      type="button"
                      onClick={onToggleMute}
                      disabled={callPhase === 'ended'}
                      className={`h-14 rounded-2xl flex flex-col items-center justify-center gap-1 transition-colors ${
                        isMuted
                          ? 'bg-white text-slate-900'
                          : 'bg-slate-800/80 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      {isMuted ? (
                        <MicOff className="w-5 h-5" />
                      ) : (
                        <Mic className="w-5 h-5" />
                      )}
                      <span className="text-[10px] font-medium">
                        {isMuted ? 'إلغاء الكتم' : 'كتم الصوت'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowInCallKeypad((v) => !v)}
                      disabled={callPhase === 'ended'}
                      className={`h-14 rounded-2xl flex flex-col items-center justify-center gap-1 transition-colors ${
                        showInCallKeypad
                          ? 'bg-white text-slate-900'
                          : 'bg-slate-800/80 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <Grid className="w-5 h-5" />
                      <span className="text-[10px] font-medium">الأرقام</span>
                    </button>

                    <button
                      type="button"
                      onClick={onToggleSpeaker}
                      disabled={callPhase === 'ended'}
                      className={`h-14 rounded-2xl flex flex-col items-center justify-center gap-1 transition-colors ${
                        isSpeakerOn
                          ? 'bg-white text-slate-900'
                          : 'bg-slate-800/80 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <Volume2 className="w-5 h-5" />
                      <span className="text-[10px] font-medium">السماعة</span>
                    </button>
                  </div>

                  {callPhase !== 'ended' && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={onHangupCall}
                        aria-label="إنهاء المكالمة"
                        className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-rose-950/60"
                      >
                        <PhoneOff className="w-7 h-7 text-white" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

          {/* ================= SCREEN 3: IDLE DIALER / CONTACTS / RECENTS ================= */}
          {callPhase === 'idle' && (
            <div className="flex-1 flex flex-col justify-between">
              {phoneTab === 'keypad' && (
                <div className="flex-1 flex flex-col justify-between px-5 pt-3 pb-3">
                  {/* Quick Country Prefix Picker inside Phone */}
                  <div>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-2 no-scrollbar">
                      {COUNTRIES.slice(0, 8).map((c) => {
                        const isPrefixActive = dialInput.startsWith(c.dialDigits);
                        return (
                          <button
                            key={c.code}
                            type="button"
                            onClick={() => handlePrefixSelect(c.dialDigits)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium shrink-0 inline-flex items-center gap-1 transition-colors ${
                              isPrefixActive
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                            }`}
                          >
                            <span>{c.flag}</span>
                            <span dir="ltr" className="font-mono-num">
                              {c.dialCode}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Number LCD Display */}
                    <div className="mt-2 mb-3 px-2 min-h-[72px] flex flex-col items-center justify-center text-center">
                      <div className="flex items-center justify-center gap-2 w-full">
                        <input
                          type="tel"
                          dir="ltr"
                          value={formattedDialDisplay}
                          onChange={(e) =>
                            onDialInputChange(normalizePhoneDigits(e.target.value))
                          }
                          placeholder="+966 55 777 8888"
                          className="w-full bg-transparent text-center font-mono-num text-2xl font-bold text-white placeholder:text-slate-600 focus:outline-none"
                        />
                      </div>

                      <div className="h-5 mt-1 text-xs text-slate-400">
                        {dialInput === ECHO_TEST_NUMBER ? (
                          <span className="text-emerald-400">
                            مركز اختبار الصوت الدولي
                          </span>
                        ) : detectedCountry ? (
                          <span>
                            {detectedCountry.flag} {detectedCountry.nameAr} ·{' '}
                            <span dir="ltr" className="font-mono-num">
                              {detectedCountry.dialCode}
                            </span>
                          </span>
                        ) : dialInput ? (
                          <span>رقم دولي</span>
                        ) : (
                          <span>أدخل الرقم الدولي للاتصال</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Mobile 12-Key Dialpad */}
                  <div dir="ltr" className="grid grid-cols-3 gap-2.5 max-w-[276px] mx-auto w-full">
                    {KEYPAD_KEYS.map((item) => (
                      <button
                        key={item.digit}
                        type="button"
                        onClick={() => handleDialKey(item.digit)}
                        className="keypad-btn h-[58px] rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-800/90 flex flex-col items-center justify-center"
                      >
                        <span className="font-mono-num text-2xl font-semibold text-white leading-none">
                          {item.digit}
                        </span>
                        {item.letters && (
                          <span className="text-[9px] text-slate-400 tracking-widest mt-1">
                            {item.letters}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  {/* Call & Backspace Action Row */}
                  <div className="mt-3 grid grid-cols-3 items-center max-w-[276px] mx-auto w-full">
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => onStartCall(ECHO_TEST_NUMBER)}
                        className="h-11 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-medium text-slate-300 whitespace-nowrap"
                      >
                        اختبار صوت
                      </button>
                    </div>

                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => onStartCall(dialInput)}
                        aria-label="إجراء مكالمة"
                        className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-emerald-950/60"
                      >
                        <Phone className="w-7 h-7 text-white" />
                      </button>
                    </div>

                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={handleBackspace}
                        disabled={!dialInput}
                        aria-label="مسح رقم"
                        className="w-12 h-12 rounded-full hover:bg-slate-900 disabled:opacity-30 flex items-center justify-center text-slate-300 transition-colors"
                      >
                        <Delete className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {phoneTab === 'contacts' && (
                <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2">
                  <h4 className="text-xs font-semibold text-slate-400 px-1 mb-2">
                    الأرقام المتصلة الآن
                  </h4>

                  {/* Echo Test Line */}
                  <button
                    type="button"
                    onClick={() => {
                      onDialInputChange(ECHO_TEST_NUMBER);
                      onStartCall(ECHO_TEST_NUMBER);
                    }}
                    className="w-full p-3 rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/50 flex items-center justify-between gap-2 text-right transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">
                        اختبار الصوت (الصدى)
                      </div>
                      <div dir="ltr" className="font-mono-num text-xs text-emerald-400 text-left">
                        {ECHO_TEST_FORMATTED}
                      </div>
                    </div>
                    <span className="w-9 h-9 rounded-full bg-emerald-600/20 text-emerald-400 flex items-center justify-center shrink-0">
                      <Phone className="w-4 h-4" />
                    </span>
                  </button>

                  {otherOnlineUsers.length === 0 ? (
                    <div className="text-center py-10 px-4 text-xs text-slate-500 leading-relaxed">
                      لا يوجد متصلون آخرون في هذه اللحظة. شارك رقمك أو افتح نافذة ثانية للتجربة.
                    </div>
                  ) : (
                    otherOnlineUsers.map((entry) => {
                      const c = getCountryByCode(entry.countryCode);
                      return (
                        <button
                          key={entry.normalized}
                          type="button"
                          onClick={() => {
                            onDialInputChange(entry.normalized);
                            onStartCall(entry.normalized);
                          }}
                          className="w-full p-3 rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/50 flex items-center justify-between gap-2 text-right transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                              {c && <span>{c.flag}</span>}
                              <span className="truncate">{entry.displayName}</span>
                            </div>
                            <div dir="ltr" className="font-mono-num text-xs text-slate-400 text-left">
                              {entry.formatted}
                            </div>
                          </div>
                          <span className="w-9 h-9 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                            <Phone className="w-4 h-4" />
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {phoneTab === 'recents' && (
                <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2">
                  <h4 className="text-xs font-semibold text-slate-400 px-1 mb-2">
                    أحدث المكالمات
                  </h4>
                  {history.length === 0 ? (
                    <div className="text-center py-12 text-xs text-slate-500">
                      لا توجد مكالمات مسجلة في هذه الجلسة بعد.
                    </div>
                  ) : (
                    history.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onDialInputChange(item.peerNormalized);
                          setPhoneTab('keypad');
                        }}
                        className="w-full p-3 rounded-2xl bg-slate-900 border border-slate-800 hover:bg-slate-800/80 flex items-center justify-between gap-2 text-right"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {item.status === 'missed' || item.status === 'declined' ? (
                            <PhoneMissed className="w-4 h-4 text-rose-400 shrink-0" />
                          ) : item.direction === 'incoming' ? (
                            <PhoneIncoming className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <PhoneOutgoing className="w-4 h-4 text-sky-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">
                              {item.peerName}
                            </div>
                            <div dir="ltr" className="font-mono-num text-[11px] text-slate-400 text-left">
                              {item.peerFormatted}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                          {item.durationSeconds > 0
                            ? formatDuration(item.durationSeconds)
                            : '—'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}

              {/* Bottom Mobile Navigation Tabs */}
              <div className="grid grid-cols-3 border-t border-slate-800 bg-slate-950/95 px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => setPhoneTab('keypad')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    phoneTab === 'keypad'
                      ? 'text-emerald-400'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <Grid className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">لوحة المفاتيح</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPhoneTab('contacts')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    phoneTab === 'contacts'
                      ? 'text-emerald-400'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">
                    المتصلون ({otherOnlineUsers.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPhoneTab('recents')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    phoneTab === 'recents'
                      ? 'text-emerald-400'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">السجل</span>
                </button>
              </div>
            </div>
          )}

          {/* Bottom Home Gesture Indicator */}
          <div className="py-2 flex justify-center bg-slate-950">
            <div className="w-28 h-1 rounded-full bg-slate-700" />
          </div>
        </div>
      </div>
    </div>
  );
}
