import { ArrowRight, ExternalLink, Hash, Phone, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { AccountLineCard } from './components/AccountLineCard.tsx';
import { AdminDashboardModal, MessengerLogoIcon } from './components/AdminDashboardModal.tsx';
import { ContactsFavoritesPanel } from './components/ContactsFavoritesPanel.tsx';
import { DirectoryAndHistoryPanel } from './components/DirectoryAndHistoryPanel.tsx';
import { GoldenCheckoutModal } from './components/GoldenCheckoutModal.tsx';
import { MobilePhoneDevice } from './components/MobilePhoneDevice.tsx';
import { NumberSetupPanel } from './components/NumberSetupPanel.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { useLiveOnlineCount } from './hooks/useLiveOnlineCount.ts';
import { useWebRtcPhone } from './hooks/useWebRtcPhone.ts';

export default function App() {
  const isGuestTab = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('mode') === 'new-line';
  }, []);

  const [isStandalonePwa, setIsStandalonePwa] = useState(false);
  const [mobileView, setMobileView] = useState<'phone' | 'reserve'>('phone');
  const [isEditingNumber, setIsEditingNumber] = useState(false);
  const [numberSetupMode, setNumberSetupMode] = useState<'normal' | 'golden_bonus'>('normal');

  // Golden Checkout & Admin Modals
  const [goldenTarget, setGoldenTarget] = useState<{
    normalized: string;
    formatted: string;
    reasonLabel?: string;
    replacesNormalized?: string;
    pendingCountryCode?: string;
    pendingDialCode?: string;
    pendingPinLookupProof?: string;
    pendingPinLockProof?: string;
    pendingPinVerifyHash?: string;
  } | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsStandalonePwa(standalone);
  }, []);

  const {
    firebaseUser,
    account,
    hasPriorLineAccount,
    openedFromCallLink,
    loadingAccount,
    wsStatus,
    onlineCount,
    contacts,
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
    chatMessages,
    activeChatPeer,
    setActiveChatPeer,
    unreadByPeer,
    totalUnreadCount,
    typingPeers,
    awayPrompt,
    dismissAwayPrompt,
    paymentConfig,
    refreshPaymentConfig,
    signInWithGoogle,
    signOutAccount,
    claimPermanentLine,
    claimPermanentLineWithPin,
    claimGoldenBonusLine,
    restoreLineWithPin,
    updateAccountProfile,
    updatePrivacyAndGreeting,
    toggleBlockNumber,
    submitGoldenUpgradeRequest,
    setOrRotatePin,
    activateGuestTestLine,
    checkNumberAvailability,
    saveContact,
    toggleFavoriteContact,
    deleteContact,
    startOutgoingCall,
    startEchoTestCall,
    acceptIncomingCall,
    rejectIncomingCall,
    hangupCall,
    dismissCallEnded,
    toggleMute,
    toggleSpeaker,
    sendInCallDtmf,
    reconnectNetwork,
    sendChatMessage,
    sendVoicemailToPeer,
    reactToMessage,
    deleteMessageForMe,
    deleteMessageForEveryone,
    sendTypingIndicator,
    markThreadAsRead,
  } = useWebRtcPhone(isGuestTab);

  const liveOnlineCount = useLiveOnlineCount(onlineCount);

  const handleCallFromDirectory = (normalized: string) => {
    setDialInput(normalized);
    setMobileView('phone');
    void startOutgoingCall(normalized);
  };

  const handleOpenReserve = () => {
    setNumberSetupMode('normal');
    setMobileView('reserve');
    const el = document.getElementById('number-setup-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleOpenAddGoldenBonus = () => {
    setNumberSetupMode('golden_bonus');
    setIsEditingNumber(true);
    setMobileView('reserve');
    window.setTimeout(() => {
      const el = document.getElementById('number-setup-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  const phoneElement = (
    <MobilePhoneDevice
      account={account}
      openedFromCallLink={openedFromCallLink}
      wsStatus={wsStatus}
      callPhase={callPhase}
      activeCall={activeCall}
      callSeconds={callSeconds}
      isMuted={isMuted}
      isSpeakerOn={isSpeakerOn}
      audioLevel={audioLevel}
      dialInput={dialInput}
      onDialInputChange={setDialInput}
      contacts={contacts}
      history={history}
      chatMessages={chatMessages}
      activeChatPeer={activeChatPeer}
      unreadByPeer={unreadByPeer}
      totalUnreadCount={totalUnreadCount}
      typingPeers={typingPeers}
      awayPrompt={awayPrompt}
      onDismissAwayPrompt={dismissAwayPrompt}
      onSelectChatPeer={setActiveChatPeer}
      onMarkThreadRead={markThreadAsRead}
      onSendChatMessage={sendChatMessage}
      onSendVoicemail={sendVoicemailToPeer}
      onReactToMessage={reactToMessage}
      onDeleteForMe={deleteMessageForMe}
      onDeleteForEveryone={deleteMessageForEveryone}
      onTyping={sendTypingIndicator}
      onToggleBlockNumber={toggleBlockNumber}
      onStartCall={(target) => void startOutgoingCall(target)}
      onAcceptCall={() => void acceptIncomingCall()}
      onRejectCall={rejectIncomingCall}
      onHangupCall={hangupCall}
      onDismissCallEnded={dismissCallEnded}
      onToggleMute={toggleMute}
      onToggleSpeaker={toggleSpeaker}
      onSendDtmf={sendInCallDtmf}
      onOpenReserveNumber={handleOpenReserve}
      onOpenAddGoldenBonus={handleOpenAddGoldenBonus}
      onSaveContact={saveContact}
      onToggleFavorite={toggleFavoriteContact}
      onDeleteContact={deleteContact}
    />
  );

  const managementSections = (
    <div id="number-setup-section" className="space-y-6">
      {openedFromCallLink && !account && !loadingAccount && dialInput && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-emerald-950">
              الرقم جاهز للاتصال المباشر — لا تحتاج للتسجيل أو حجز رقم
            </h2>
            <p className="text-xs text-emerald-800 leading-relaxed">
              هذا رابط اتصال عام؛ يظهر الرقم تلقائياً داخل لوحة الهاتف بجانبك ويمكنك الضغط على الاتصال مباشرة، أو حجز رقم خاص بك لاحقاً (اختياري).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void startOutgoingCall(dialInput)}
            className="h-11 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Phone className="w-4 h-4" />
            <span>اتصال الآن</span>
          </button>
        </div>
      )}

      {loadingAccount ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <div className="h-6 w-48 bg-slate-200 rounded animate-pulse" />
          <div className="h-12 w-full bg-slate-100 rounded-xl animate-pulse" />
          <div className="h-24 w-full bg-slate-100 rounded-xl animate-pulse" />
        </div>
      ) : account && !isEditingNumber ? (
        <AccountLineCard
          account={account}
          wsStatus={wsStatus}
          goldenPriceUsd={paymentConfig.goldenPriceUsd}
          onEchoTest={() => {
            setMobileView('phone');
            void startEchoTestCall();
          }}
          onEditNumber={() => {
            setNumberSetupMode('normal');
            setIsEditingNumber(true);
          }}
          onAddGoldenBonus={handleOpenAddGoldenBonus}
          onOpenGoldenCheckout={(target) =>
            setGoldenTarget(
              target || {
                normalized: account.normalized,
                formatted: account.formatted,
                reasonLabel: 'ترقية إلى العضوية الذهبية الملكية',
              }
            )
          }
          onUpdateProfile={updateAccountProfile}
          onUpdatePrivacyAndGreeting={updatePrivacyAndGreeting}
          onToggleBlockNumber={toggleBlockNumber}
          onSetOrRotatePin={setOrRotatePin}
          onReconnectNetwork={reconnectNetwork}
          onSignOut={async () => {
            setNumberSetupMode('normal');
            setIsEditingNumber(false);
            await signOutAccount();
          }}
        />
      ) : (
        <NumberSetupPanel
          firebaseUser={firebaseUser}
          isGuestTab={isGuestTab}
          existingAccount={account}
          hasPriorLineAccount={hasPriorLineAccount}
          goldenPriceUsd={paymentConfig.goldenPriceUsd}
          goldenBonusMode={numberSetupMode === 'golden_bonus'}
          onClaimGoldenBonus={async (params) => {
            await claimGoldenBonusLine(params);
            setNumberSetupMode('normal');
            setIsEditingNumber(false);
          }}
          onOpenGoldenCheckout={(info) => setGoldenTarget(info)}
          onSignInGoogle={signInWithGoogle}
          onClaimPermanent={async (params) => {
            const outcome = await claimPermanentLine(params);
            setMobileView('phone');
            return outcome;
          }}
          onClaimWithPin={async (params) => {
            const outcome = await claimPermanentLineWithPin(params);
            setMobileView('phone');
            return outcome;
          }}
          onRestoreWithPin={async (params) => {
            await restoreLineWithPin(params);
            setMobileView('phone');
          }}
          onActivateGuestLine={(acc, ticket) => {
            activateGuestTestLine(acc, ticket);
            setMobileView('phone');
          }}
          onCheckAvailability={checkNumberAvailability}
          onCancelEdit={
            account
              ? () => {
                  setNumberSetupMode('normal');
                  setIsEditingNumber(false);
                }
              : undefined
          }
        />
      )}

      <ContactsFavoritesPanel
        contacts={contacts}
        onCallNumber={handleCallFromDirectory}
        onSaveContact={saveContact}
        onToggleFavorite={toggleFavoriteContact}
        onDeleteContact={deleteContact}
      />

      <DirectoryAndHistoryPanel
        liveOnlineCount={liveOnlineCount}
        history={history}
        onCallNumber={handleCallFromDirectory}
      />
    </div>
  );

  const lockMobileViewport = mobileView === 'phone';

  return (
    <div
      dir="rtl"
      className={`bg-[#F5F6F8] text-slate-900 flex flex-col ${
        lockMobileViewport
          ? isStandalonePwa
            ? 'h-[100dvh] overflow-hidden overscroll-none'
            : 'h-[100dvh] overflow-hidden overscroll-none lg:h-auto lg:min-h-screen lg:overflow-visible'
          : 'min-h-screen'
      }`}
    >
      {/* Remote WebRTC Audio Output */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Compact Top Navigation Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shrink-0">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-11 sm:h-12 flex items-center justify-between gap-2 sm:gap-5">
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <a
              href="/"
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <img
                src="/favicon.png"
                alt="شعار زاد"
                className="w-7 h-7 rounded-lg object-cover border border-slate-200 shadow-2xs"
              />
              <span className="font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-900">
                زاد
              </span>
              <span dir="ltr" className="hidden sm:inline text-[11px] font-bold text-slate-400">
                ZADTOO
              </span>
            </a>

            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-[11px] font-bold text-emerald-800 font-mono-num tabular-nums whitespace-nowrap shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>{liveOnlineCount} متصل الآن</span>
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600">
            <a
              href="#number-setup-section"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              حجز رقم
            </a>
            <a
              href="#favorites"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              المفضلة
            </a>
            <a
              href="#directory"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              اختبار الصوت
            </a>
            <a
              href="#history"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              سجل المكالمات
            </a>
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* On Mobile or Standalone PWA: Compact switch between Phone & Number Reservation */}
            <div className={isStandalonePwa ? 'flex items-center gap-1.5' : 'flex lg:hidden items-center gap-1.5'}>
              {mobileView === 'phone' ? (
                <button
                  type="button"
                  onClick={() => setMobileView('reserve')}
                  className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Hash className="w-3 h-3 text-emerald-400" />
                  <span>{account ? 'رقمي' : 'حجز رقم'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setMobileView('phone')}
                  className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Phone className="w-3 h-3" />
                  <span>الاتصال</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              title={account ? 'حسابي وتسجيل الدخول' : 'تسجيل الدخول والانضمام'}
              className="h-8 px-2.5 rounded-lg border border-sky-200 bg-sky-50/70 hover:bg-sky-100/80 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <MessengerLogoIcon className="w-4 h-4 shrink-0" />
              <span>{account ? 'حسابي' : 'دخول'}</span>
            </button>

            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 max-w-7xl w-full mx-auto ${
          lockMobileViewport
            ? isStandalonePwa
              ? 'min-h-0 flex flex-col px-2 py-1'
              : 'min-h-0 flex flex-col px-2 py-1 lg:block lg:px-6 lg:py-5 lg:space-y-6'
            : 'px-3 sm:px-6 py-3 sm:py-5 space-y-5'
        }`}
      >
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

        {/* MOBILE / STANDALONE PWA VIEW */}
        <div
          className={
            isStandalonePwa
              ? 'flex-1 min-h-0 flex flex-col'
              : 'flex-1 min-h-0 flex flex-col lg:hidden'
          }
        >
          {mobileView === 'phone' ? (
            <div className="flex-1 min-h-0 flex flex-col items-center justify-center">
              {phoneElement}
            </div>
          ) : (
            <div className="space-y-3 pb-4">
              <div className="flex items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-2.5">
                <button
                  type="button"
                  onClick={() => setMobileView('phone')}
                  className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>العودة لإجراء اتصال</span>
                </button>
                <span className="text-xs font-semibold text-slate-600">
                  حجز رقم وإدارة المفضلة
                </span>
              </div>
              {managementSections}
            </div>
          )}
        </div>

        {/* DESKTOP WORKSPACE VIEW */}
        {!isStandalonePwa && (
          <div className="hidden lg:block space-y-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-3xl">
                <h1 className="font-display text-4xl font-extrabold text-slate-900 leading-tight [text-wrap:balance]">
                  رقمك الدولي الدائم، مراسلات فورية واتصال مباشر عبر الرابط
                </h1>
                <p className="mt-2.5 text-base text-slate-600 leading-relaxed">
                  أرسل رابط رقمك لأي صديق ليتصل بك فوراً دون تسجيل، أو احجز رقمك الفلسطيني أو الدولي مع شات خاص، رسائل صوتية عند الغياب، وأرقام ملكية بالعضوية الذهبية.
                </p>
              </div>

              <a
                href="/?mode=new-line"
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <span>فتح خط ثانٍ للتجربة</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="grid lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-7">{managementSections}</div>
              <div className="lg:col-span-5 lg:sticky lg:top-20">{phoneElement}</div>
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200/70 bg-white/80 shrink-0">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-1.5 sm:py-2.5 flex flex-wrap items-center justify-between gap-2 text-[10px] sm:text-[11px] font-light text-slate-400">
          {!isStandalonePwa && (
            <span className="hidden lg:inline text-slate-400">
              زاد (ZADTOO) — اتصالات صوتية دولية عبر WebRTC
            </span>
          )}
          <div className="w-full lg:w-auto flex flex-wrap items-center justify-center lg:justify-end gap-1.5 text-[10px] sm:text-[11px] font-light text-slate-400">
            <span>برمجة خدمات ابوسليم الإلكترونية</span>
            <span aria-hidden="true">·</span>
            <a
              href="https://web.zadtoo.com"
              target="_blank"
              rel="noopener noreferrer"
              dir="ltr"
              className="text-slate-400 hover:text-slate-600 transition-colors underline underline-offset-2 decoration-slate-300"
            >
              web.zadtoo.com
            </a>
          </div>
        </div>
      </footer>

      <GoldenCheckoutModal
        open={Boolean(goldenTarget)}
        targetNormalized={goldenTarget?.normalized || ''}
        targetNumberFormatted={goldenTarget?.formatted || ''}
        displayName={account?.displayName || firebaseUser?.displayName || 'مستخدم زاد'}
        reasonLabel={goldenTarget?.reasonLabel}
        replacesNormalized={goldenTarget?.replacesNormalized}
        pendingCountryCode={goldenTarget?.pendingCountryCode}
        pendingDialCode={goldenTarget?.pendingDialCode}
        pendingPinLookupProof={goldenTarget?.pendingPinLookupProof}
        pendingPinLockProof={goldenTarget?.pendingPinLockProof}
        pendingPinVerifyHash={goldenTarget?.pendingPinVerifyHash}
        accountAuthMode={account?.authMode}
        paymentConfig={paymentConfig}
        onClose={() => setGoldenTarget(null)}
        onSubmitRequest={submitGoldenUpgradeRequest}
      />

      <AdminDashboardModal
        open={adminOpen}
        firebaseUser={firebaseUser}
        account={account}
        liveOnlineCount={liveOnlineCount}
        paymentConfig={paymentConfig}
        onPaymentConfigSaved={refreshPaymentConfig}
        onRestoreWithPin={async (params) => {
          await restoreLineWithPin(params);
          setMobileView('phone');
        }}
        onOpenReserveNumber={handleOpenReserve}
        onSignOutAccount={signOutAccount}
        onClose={() => setAdminOpen(false)}
      />

      <OfflineIndicator />
    </div>
  );
}
