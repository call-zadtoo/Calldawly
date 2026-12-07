import { ExternalLink, X } from 'lucide-react';
import { useMemo } from 'react';
import { AccountLineCard } from './components/AccountLineCard.tsx';
import { DirectoryAndHistoryPanel } from './components/DirectoryAndHistoryPanel.tsx';
import { MobilePhoneDevice } from './components/MobilePhoneDevice.tsx';
import { NumberSetupPanel } from './components/NumberSetupPanel.tsx';
import { useWebRtcPhone } from './hooks/useWebRtcPhone.ts';

export default function App() {
  const isGuestTab = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('mode') === 'new-line';
  }, []);

  const {
    account,
    loadingAccount,
    wsStatus,
    directory,
    callPhase,
    activeCall,
    callSeconds,
    isMuted,
    isSpeakerOn,
    audioLevel,
    errorBanner,
    setErrorBanner,
    history,
    dialInput,
    setDialInput,
    remoteAudioRef,
    setAuthenticatedLine,
    releaseLine,
    startOutgoingCall,
    startEchoTestCall,
    acceptIncomingCall,
    rejectIncomingCall,
    hangupCall,
    toggleMute,
    toggleSpeaker,
    sendInCallDtmf,
  } = useWebRtcPhone(isGuestTab);

  const handleCallFromDirectory = (normalized: string) => {
    setDialInput(normalized);
    void startOutgoingCall(normalized);
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F5F6F8] text-slate-900 flex flex-col">
      {/* Remote WebRTC Audio Output */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Top Navigation Bar (3-zone contract) */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            className="font-display text-2xl font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            رنين
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#number-setup"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              الرقم الدولي
            </a>
            <a
              href="#directory"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              المتصلون الآن
            </a>
            <a
              href="#history"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              سجل المكالمات
            </a>
            <a
              href="#how-it-works"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              طريقة العمل
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href="/?mode=new-line"
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <span>فتح خط ثانٍ للتجربة</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* Hero Intro */}
        <div className="max-w-3xl">
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 leading-tight [text-wrap:balance]">
            رقمك الدولي الدائم للاتصال والاستقبال مباشرة من المتصفح
          </h1>
          <p className="mt-2.5 text-sm sm:text-base text-slate-600 leading-relaxed">
            حدد الدولة واختر رقماً مميزاً ليبقى ثابتاً في حسابك، ثم شاركه مع أي شخص لإجراء مكالمات صوتية مجانية بواجهة موبايل متكاملة.
          </p>
        </div>

        {/* Dismissible Error Notice */}
        {errorBanner && (
          <div
            role="alert"
            className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between gap-4 text-sm text-rose-800"
          >
            <span className="font-medium">{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              aria-label="إغلاق التنبيه"
              className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-700 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Primary 2-Column Workspace: Setup/Account + Realistic Mobile Phone */}
        <div className="grid lg:grid-cols-12 gap-8 items-start">
          {/* Account, Country/VIP Picker, Directory & Call History */}
          <div className="lg:col-span-7 space-y-6 order-2 lg:order-1">
            {loadingAccount ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
                <div className="h-6 w-48 bg-slate-200 rounded animate-pulse" />
                <div className="h-12 w-full bg-slate-100 rounded-xl animate-pulse" />
                <div className="h-24 w-full bg-slate-100 rounded-xl animate-pulse" />
              </div>
            ) : account ? (
              <AccountLineCard
                account={account}
                wsStatus={wsStatus}
                onEchoTest={() => void startEchoTestCall()}
                onReleaseLine={releaseLine}
              />
            ) : (
              <NumberSetupPanel
                isGuestTab={isGuestTab}
                onClaimed={setAuthenticatedLine}
              />
            )}

            <DirectoryAndHistoryPanel
              myNormalized={account?.normalized}
              directory={directory}
              history={history}
              onCallNumber={handleCallFromDirectory}
            />
          </div>

          {/* Realistic Mobile Phone Frame with Keypad & Call Screens */}
          <div className="lg:col-span-5 lg:sticky lg:top-6 order-1 lg:order-2">
            <MobilePhoneDevice
              account={account}
              wsStatus={wsStatus}
              callPhase={callPhase}
              activeCall={activeCall}
              callSeconds={callSeconds}
              isMuted={isMuted}
              isSpeakerOn={isSpeakerOn}
              audioLevel={audioLevel}
              dialInput={dialInput}
              onDialInputChange={setDialInput}
              directory={directory}
              history={history}
              onStartCall={(target) => void startOutgoingCall(target)}
              onAcceptCall={() => void acceptIncomingCall()}
              onRejectCall={rejectIncomingCall}
              onHangupCall={hangupCall}
              onToggleMute={toggleMute}
              onToggleSpeaker={toggleSpeaker}
              onSendDtmf={sendInCallDtmf}
            />
          </div>
        </div>

        {/* How it Works Section */}
        <section
          id="how-it-works"
          className="pt-6 border-t border-slate-200 grid md:grid-cols-3 gap-6"
        >
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <h3 className="text-base font-bold text-slate-900">
              01. اختر دولتك ورقمك المميز
            </h3>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              تظهر المقدمة الدولية تلقائياً مع باقة أرقام مميزة متاحة للحجز الفوري أو إمكانية تخصيص رقمك الخاص.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <h3 className="text-base font-bold text-slate-900">
              02. شارك الرقم أو الرابط المباشر
            </h3>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              يبقى رقمك محفوظاً في حسابك مع رمز استرداد اختياري، ويمكن لأي شخص طلبك فوراً من داخل الموقع.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <h3 className="text-base font-bold text-slate-900">
              03. اتصال واستقبال بواجهة موبايل
            </h3>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              اتصل واستقبل المكالمات الصوتية مجاناً عبر WebRTC مع لوحة أرقام موبايل كاملة أثناء الطلب والمكالمة.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>رنين — اتصالات صوتية دولية عبر الويب</span>
          <span>اتصال مباشر مشفر عبر WebRTC</span>
        </div>
      </footer>
    </div>
  );
}
