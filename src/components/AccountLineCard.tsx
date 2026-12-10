import {
  AlertTriangle,
  Ban,
  Bell,
  Camera,
  Check,
  Clock,
  Copy,
  Crown,
  Download,
  Edit3,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  PhoneCall,
  PhoneOff,
  Plus,
  Radio,
  Share2,
  Shield,
  Trash2,
  User,
  Voicemail,
  Volume2,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { getCountryByCode, normalizePhoneDigits } from '../data/countries.ts';
import {
  isAccountPendingPayment,
  isAccountTrialExpired,
  isGoldenMembershipActive,
  type WsConnectionStatus,
} from '../hooks/useWebRtcPhone.ts';
import type { AwayGreetingConfig, AwayGreetingMode, UserLineAccount } from '../types.ts';
import { buildPublicCallLink, compressAvatarFile } from '../utils/callLink.ts';
import { DEFAULT_AWAY_TEXT, speakArabicAwayGreeting } from '../utils/mediaHelpers.ts';
import { isValidFourDigitPin } from '../utils/pinCrypto.ts';
import { QrCodeCard } from './QrCodeCard.tsx';
import { VoiceRecorderControl } from './VoiceRecorderControl.tsx';

export interface GoldenCheckoutTargetInput {
  normalized: string;
  formatted: string;
  reasonLabel: string;
  replacesNormalized?: string;
  pendingCountryCode?: string;
  pendingDialCode?: string;
}

interface AccountLineCardProps {
  account: UserLineAccount;
  wsStatus: WsConnectionStatus;
  goldenPriceUsd: number;
  onEchoTest: () => void;
  onEditNumber: () => void;
  onAddGoldenBonus: () => void;
  onOpenGoldenCheckout: (target?: GoldenCheckoutTargetInput) => void;
  onUpdateProfile: (params: { displayName: string; avatarUrl?: string }) => Promise<void>;
  onUpdatePrivacyAndGreeting: (params: {
    rejectAllCalls?: boolean;
    awayGreeting?: AwayGreetingConfig;
    blockedNumbers?: string[];
  }) => Promise<void>;
  onToggleBlockNumber: (normalized: string) => Promise<boolean>;
  onSetOrRotatePin: (params: { newPin4: string; currentPin4?: string }) => Promise<void>;
  onReconnectNetwork: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

function formatRemainingDuration(targetMs?: number): string {
  if (!targetMs || targetMs <= Date.now()) return 'أقل من ساعة';
  const diffMs = targetMs - Date.now();
  const totalHours = Math.max(1, Math.floor(diffMs / (1000 * 60 * 60)));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 1) {
    return `${days} ${days === 1 ? 'يوم' : days === 2 ? 'يومان' : days <= 10 ? 'أيام' : 'يوماً'}${hours > 0 ? ` و${hours} ساعة` : ''}`;
  }
  return `${totalHours} ساعة`;
}

export function AccountLineCard({
  account,
  wsStatus,
  goldenPriceUsd,
  onEchoTest,
  onEditNumber,
  onAddGoldenBonus,
  onOpenGoldenCheckout,
  onUpdateProfile,
  onUpdatePrivacyAndGreeting,
  onToggleBlockNumber,
  onSetOrRotatePin,
  onReconnectNetwork,
  onSignOut,
}: AccountLineCardProps) {
  const [copiedType, setCopiedType] = useState<'number' | 'link' | null>(null);
  const [copiedBonusKey, setCopiedBonusKey] = useState<string | null>(null);
  const [notifStatus, setNotifStatus] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );

  // Profile & Photo Editor State
  const [profileOpen, setProfileOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const [editName, setEditName] = useState(account.displayName);
  const [editAvatar, setEditAvatar] = useState<string>(account.avatarUrl || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 4-Digit Secret PIN Editor State
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [pinFeedback, setPinFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Privacy, Call Blocking & Away Voice Greeting State
  const [rejectAllCalls, setRejectAllCalls] = useState(Boolean(account.rejectAllCalls));
  const [awayMode, setAwayMode] = useState<AwayGreetingMode>(
    account.awayGreeting?.mode || 'none'
  );
  const [awayText, setAwayText] = useState(
    account.awayGreeting?.text || DEFAULT_AWAY_TEXT
  );
  const [awayAudio, setAwayAudio] = useState(
    account.awayGreeting?.audioDataUrl || ''
  );
  const [blockInput, setBlockInput] = useState('');
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [privacyFeedback, setPrivacyFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    setEditName(account.displayName);
    setEditAvatar(account.avatarUrl || '');
    setRejectAllCalls(Boolean(account.rejectAllCalls));
    setAwayMode(account.awayGreeting?.mode || 'none');
    setAwayText(account.awayGreeting?.text || DEFAULT_AWAY_TEXT);
    setAwayAudio(account.awayGreeting?.audioDataUrl || '');
  }, [account]);

  const country = getCountryByCode(account.countryCode);
  const publicCallLink = buildPublicCallLink(account.normalized);
  const isPendingPay = isAccountPendingPayment(account);
  const isTrialExpired = isAccountTrialExpired(account);
  const isLocked = isPendingPay || isTrialExpired;
  const isGoldenActive = isGoldenMembershipActive(account);
  const extraLines = account.extraLines || [];
  const hasPendingSwitch = Boolean(
    account.pendingNormalized &&
      account.pendingHoldUntilMs &&
      account.pendingHoldUntilMs > Date.now()
  );

  const handleCopy = async (kind: 'number' | 'link') => {
    const text = kind === 'number' ? account.formatted : publicCallLink;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 2200);
    } catch {
      // ignore clipboard fallback
    }
  };

  const handleCopyBonus = async (normalized: string, text: string, kind: 'number' | 'link') => {
    const key = `${normalized}:${kind}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBonusKey(key);
      window.setTimeout(() => setCopiedBonusKey(null), 2000);
    } catch {
      // ignore clipboard fallback
    }
  };

  const handleShareLink = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `اتصل بي عبر زاد (ZADTOO) — ${account.displayName}`,
          text: `اتصل بي مباشرة عبر هذا الرابط (${account.formatted}):`,
          url: publicCallLink,
        });
        return;
      } catch {
        // fall back to copy
      }
    }
    await handleCopy('link');
  };

  const handleDownloadQr = async () => {
    try {
      const dataUrl = await QRCode.toDataURL(publicCallLink, {
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'M',
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `zadtoo-qr-${account.normalized}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      // ignore download errors
    }
  };

  const handleEnableNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const result = await Notification.requestPermission();
      setNotifStatus(result);
    } catch {
      // ignore
    }
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProfileFeedback(null);
    try {
      const compressed = await compressAvatarFile(file);
      setEditAvatar(compressed);
      setProfileOpen(true);
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحميل الصورة.',
      });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);
    setSavingProfile(true);
    try {
      await onUpdateProfile({
        displayName: editName,
        avatarUrl: editAvatar,
      });
      setProfileFeedback({
        type: 'ok',
        text: 'تم حفظ الاسم والصورة في قاعدة البيانات.',
      });
    } catch (err) {
      setProfileFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ التعديلات.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinFeedback(null);

    if (!isValidFourDigitPin(newPin)) {
      setPinFeedback({ type: 'err', text: 'أدخل 4 أرقام سرية صحيحة.' });
      return;
    }
    if (account.authMode === 'pin' && !isValidFourDigitPin(currentPin)) {
      setPinFeedback({ type: 'err', text: 'أدخل الأرقام الأربعة الحالية للتحقق.' });
      return;
    }

    setSavingPin(true);
    try {
      await onSetOrRotatePin({
        newPin4: newPin,
        currentPin4: account.authMode === 'pin' ? currentPin : undefined,
      });
      setCurrentPin('');
      setNewPin('');
      setPinFeedback({
        type: 'ok',
        text: 'تم حفظ الأرقام الأربعة السرية لتثبيت ملكية رقمك.',
      });
    } catch (err) {
      setPinFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحديث الأرقام السرية.',
      });
    } finally {
      setSavingPin(false);
    }
  };

  const handleSavePrivacy = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrivacyFeedback(null);
    setSavingPrivacy(true);
    try {
      await onUpdatePrivacyAndGreeting({
        rejectAllCalls,
        awayGreeting: {
          mode: awayMode,
          text: awayText.trim(),
          audioDataUrl: awayMode === 'recorded' ? awayAudio : undefined,
        },
      });
      setPrivacyFeedback({
        type: 'ok',
        text: 'تم حفظ إعدادات الخصوصية والرد الصوتي الآلي بنجاح.',
      });
    } catch (err) {
      setPrivacyFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ إعدادات الخصوصية.',
      });
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handleQuickBlock = async () => {
    const clean = normalizePhoneDigits(blockInput);
    if (clean.length < 6) return;
    setPrivacyFeedback(null);
    try {
      await onToggleBlockNumber(clean);
      setBlockInput('');
    } catch (err) {
      setPrivacyFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حظر الرقم.',
      });
    }
  };

  const blockedList = account.blockedNumbers || [];

  return (
    <section
      className={`bg-white border rounded-2xl p-5 sm:p-6 space-y-5 ${
        isTrialExpired
          ? 'border-rose-300 ring-1 ring-rose-200/70'
          : isPendingPay || account.isGolden
            ? 'border-amber-300 ring-1 ring-amber-200/70'
            : 'border-slate-200'
      }`}
    >
      {/* Pending 3-Day Hold OR Expired 7-Day Trial (30-Day Grace) Status Alerts */}
      {isPendingPay && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 max-w-xl">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                حجز مبدئي لمدة 3 أيام — متبقي {formatRemainingDuration(account.pendingHoldExpiresAtMs)} لتأكيد الدفع
              </span>
            </div>
            <p className="text-xs text-amber-900 leading-relaxed">
              هذا الرقم مثبت باسمك مبدئياً ولن يعمل للاتصال أو الرسائل حتى يتم تأكيد دفع الاشتراك السنوي (${goldenPriceUsd}/سنة). إذا مضت مهلة الـ 3 أيام دون تأكيد يسقط الرقم ويعود متاحاً للجميع.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenGoldenCheckout({
                normalized: account.normalized,
                formatted: account.formatted,
                reasonLabel: `تأكيد الدفع وتفعيل الرقم (${goldenPriceUsd}$/سنة)`,
              })
            }
            className="h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0"
          >
            <Crown className="w-4 h-4" />
            <span>إتمام الدفع وتفعيل الرقم (${goldenPriceUsd})</span>
          </button>
        </div>
      )}

      {isTrialExpired && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 max-w-xl">
            <div className="flex items-center gap-2 text-xs font-extrabold text-rose-950">
              <Lock className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                الرقم مغلق وغير مفعل (انتهت الـ 7 أيام) — متبقي {formatRemainingDuration(account.graceUntilMs)} قبل الشطب النهائي
              </span>
            </div>
            <p className="text-xs text-rose-900 leading-relaxed">
              يبقى الرقم محفوظاً في حسابك لمدة 30 يوماً قبل شطبه نهائياً وإعادته للجميع. يمكنك ترقية هذا الرقم ليصبح فعالاً سنوياً مقابل ${goldenPriceUsd} أو اختيار رقم جديد ودفع رسومه.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                onOpenGoldenCheckout({
                  normalized: account.normalized,
                  formatted: account.formatted,
                  reasonLabel: `ترقية الخط سنوياً (${goldenPriceUsd}$/سنة)`,
                })
              }
              className="h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Crown className="w-4 h-4" />
              <span>ترقية الرقم الآن (${goldenPriceUsd}/سنة)</span>
            </button>
            <button
              type="button"
              onClick={onEditNumber}
              className="h-10 px-3.5 rounded-xl bg-white border border-rose-300 hover:bg-rose-100/60 text-rose-900 text-xs font-bold"
            >
              اختيار رقم آخر (${goldenPriceUsd})
            </button>
          </div>
        </div>
      )}

      {hasPendingSwitch && account.pendingNormalized && (
        <div className="p-4 rounded-2xl bg-amber-50/90 border border-amber-300 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 max-w-xl">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                رقم بديل مثبت مبدئياً لمدة 3 أيام:{' '}
                <span dir="ltr" className="font-mono-num">
                  {account.pendingFormatted}
                </span>
              </span>
            </div>
            <p className="text-xs text-amber-900 leading-relaxed">
              متبقي {formatRemainingDuration(account.pendingHoldUntilMs)} لإتمام الدفع (${goldenPriceUsd}/سنة). عند الاعتماد يتم تفعيل الرقم الجديد ويبقى رقمك الحالي مغلقاً ومعلقاً لمدة 30 يوماً.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenGoldenCheckout({
                normalized: account.pendingNormalized!,
                formatted: account.pendingFormatted || `+${account.pendingNormalized}`,
                reasonLabel: 'تفعيل الرقم البديل (مع تعليق الرقم القديم 30 يوماً)',
                replacesNormalized: account.normalized,
                pendingCountryCode: account.pendingCountryCode,
                pendingDialCode: account.pendingDialCode,
              })
            }
            className="h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0"
          >
            <Crown className="w-4 h-4" />
            <span>إتمام الدفع للرقم الجديد (${goldenPriceUsd})</span>
          </button>
        </div>
      )}

      {/* Top Line Overview + QR Code */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5 pb-5 border-b border-slate-100">
        <div className="flex items-start gap-3.5 min-w-0">
          {/* Circular User Photo */}
          <div className="relative shrink-0">
            <div className="w-16 h-16 rounded-full bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center">
              {account.avatarUrl ? (
                <img
                  src={account.avatarUrl}
                  alt={account.displayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-7 h-7 text-slate-400" />
              )}
            </div>
            {!account.isGuest && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="تغيير الصورة الشخصية"
                className="absolute -bottom-1 -left-1 w-7 h-7 rounded-full bg-slate-900 hover:bg-slate-800 text-white border-2 border-white flex items-center justify-center shadow-xs"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleAvatarSelected(e)}
              className="hidden"
            />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>
                {account.isGuest
                  ? 'خط تجربة مؤقت'
                  : account.authMode === 'pin'
                    ? 'خطك الدائم (محمي بـ 4 أرقام سرية)'
                    : 'خطك الدائم (مربوط بحساب Google)'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-slate-800">{account.displayName}</span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
              {country && (
                <span className="text-2xl leading-none" aria-hidden="true">
                  {country.flag}
                </span>
              )}
              <span
                dir="ltr"
                className="font-mono-num text-xl sm:text-2xl font-bold text-slate-900 tracking-tight"
              >
                {account.formatted}
              </span>
              {account.isGolden ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-bold">
                  <Crown className="w-3.5 h-3.5 text-amber-600" />
                  <span>عضوية ذهبية ملكية</span>
                </span>
              ) : isPendingPay ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-bold">
                  <Clock className="w-3.5 h-3.5 text-amber-700" />
                  <span>بانتظار الدفع (3 أيام)</span>
                </span>
              ) : isTrialExpired ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-rose-100 border border-rose-300 text-rose-900 text-[11px] font-bold">
                  <Lock className="w-3.5 h-3.5 text-rose-700" />
                  <span>مغلق (انتهت الـ 7 أيام)</span>
                </span>
              ) : !account.isGuest && account.trialExpiresAtMs ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                  <Clock className="w-3.5 h-3.5 text-emerald-600" />
                  <span>تجربة 7 أيام · متبقي {formatRemainingDuration(account.trialExpiresAtMs)}</span>
                </span>
              ) : null}
            </div>

            {account.isGolden && account.goldenExpiresAt && (
              <p className="text-[11px] text-amber-700 font-medium mt-1">
                صلاحية العضوية الذهبية حتى:{' '}
                <span dir="ltr" className="font-mono-num">
                  {account.goldenExpiresAt.slice(0, 10)}
                </span>
              </p>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <Radio
                className={`w-3.5 h-3.5 ${
                  isLocked
                    ? 'text-rose-500'
                    : wsStatus === 'connected'
                      ? 'text-emerald-600'
                      : wsStatus === 'connecting'
                        ? 'text-amber-600'
                        : 'text-slate-400'
                }`}
              />
              <span
                className={
                  isLocked
                    ? 'text-rose-700 font-semibold'
                    : wsStatus === 'connected'
                      ? 'text-emerald-700 font-medium'
                      : 'text-slate-600'
                }
              >
                {isPendingPay
                  ? 'الخط بانتظار تأكيد دفع العضوية الذهبية لتفعيله'
                  : isTrialExpired
                    ? 'الخط مغلق بعد انتهاء الأيام الـ 7 — قم بالترقية لتفعيل الاتصال'
                    : wsStatus === 'connected'
                      ? 'متصل بالشبكة وجاهز لاستقبال المكالمات'
                      : wsStatus === 'connecting'
                        ? 'جاري الاتصال بالشبكة...'
                        : 'غير متصل بالشبكة'}
              </span>
              {!isLocked && wsStatus === 'disconnected' && (
                <button
                  type="button"
                  onClick={() => void onReconnectNetwork()}
                  className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition-colors"
                >
                  إعادة الاتصال
                </button>
              )}
            </div>

            {/* Copy & Share Action Buttons */}
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy('number')}
                className="h-9 px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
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
                className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                {copiedType === 'link' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>تم نسخ الرابط</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5" />
                    <span>نسخ رابط الاتصال</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleShareLink()}
                className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>مشاركة</span>
              </button>

              {!account.isGuest && !account.isGolden && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenGoldenCheckout({
                      normalized: account.normalized,
                      formatted: account.formatted,
                      reasonLabel: `ترقية إلى العضوية الذهبية السنوية (${goldenPriceUsd}$/سنة)`,
                    })
                  }
                  className="h-9 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>ترقية سنوية (${goldenPriceUsd}/سنة)</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* QR Code Card for Direct Call Link */}
        <div className="shrink-0 flex flex-row sm:flex-col items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
          <QrCodeCard value={publicCallLink} size={118} />
          <div className="flex flex-col items-start sm:items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-semibold text-slate-700">
              QR للاتصال المباشر
            </span>
            <span
              dir="ltr"
              className="font-mono-num text-[10px] text-slate-500 max-w-[150px] truncate"
            >
              /?call={account.normalized}
            </span>
            <button
              type="button"
              onClick={() => void handleDownloadQr()}
              className="h-7 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              <span>حفظ QR</span>
            </button>
          </div>
        </div>
      </div>

      {/* Golden Membership Bonus Numbers Panel (Up to 3 Free Numbers, No Swap/Delete, Unified Incoming Calls) */}
      {account.isGolden && !account.isGuest && (
        <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-amber-50 via-amber-50/60 to-white border border-amber-300/90 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Crown className="w-4 h-4 text-amber-600 shrink-0" />
                <h3 className="text-sm font-extrabold text-amber-950">
                  الأرقام المجانية الإضافية للعضوية الذهبية ({extraLines.length} / 3)
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-white border border-amber-300 text-[10px] font-bold text-amber-900 inline-flex items-center gap-1">
                  <Lock className="w-3 h-3 text-amber-700" />
                  <span>محمية بدون تغيير أو حذف</span>
                </span>
              </div>
              <p className="text-xs text-amber-900/90 leading-relaxed">
                بامتلاكك العضوية الذهبية يمكنك حجز حتى <strong>3 أرقام إضافية مجانية</strong> تنتهي وتُجدد تلقائياً مع عضويتك الذهبية، وتستقبل جميع الاتصالات والرسائل والإشعارات على أي رقم منها مباشرة هنا.
              </p>
            </div>

            {isGoldenActive && extraLines.length < 3 ? (
              <button
                type="button"
                onClick={onAddGoldenBonus}
                className="h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>حجز رقم جديد مجاني (متبقي {3 - extraLines.length})</span>
              </button>
            ) : !isGoldenActive ? (
              <button
                type="button"
                onClick={() =>
                  onOpenGoldenCheckout({
                    normalized: account.normalized,
                    formatted: account.formatted,
                    reasonLabel: `تجديد العضوية الذهبية (${goldenPriceUsd}$/سنة)`,
                  })
                }
                className="h-10 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Crown className="w-4 h-4" />
                <span>تجديد العضوية الذهبية (${goldenPriceUsd}/سنة)</span>
              </button>
            ) : (
              <span className="px-3 py-1.5 rounded-xl bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold shrink-0">
                تم حجز الحد الأقصى (3 / 3 أرقام إضافية)
              </span>
            )}
          </div>

          {!isGoldenActive && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 font-semibold">
              انتهت مدة صلاحية العضوية الذهبية — الأرقام الإضافية متوقفة حالياً وتعود للعمل فوراً عند تجديد العضوية الذهبية.
            </div>
          )}

          {extraLines.length > 0 && (
            <div className="grid sm:grid-cols-3 gap-2.5">
              {extraLines.map((ex, idx) => {
                const exCountry = getCountryByCode(ex.countryCode);
                const exLink = buildPublicCallLink(ex.normalized);
                const numCopied = copiedBonusKey === `${ex.normalized}:number`;
                const linkCopied = copiedBonusKey === `${ex.normalized}:link`;
                return (
                  <div
                    key={ex.normalized}
                    className={`p-3 rounded-xl border bg-white flex flex-col justify-between gap-2 ${
                      isGoldenActive ? 'border-amber-200' : 'border-rose-200 opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[11px] font-bold text-amber-800 inline-flex items-center gap-1">
                        {exCountry && <span>{exCountry.flag}</span>}
                        <span>رقم ذهبي إضافي #{idx + 1}</span>
                      </span>
                      <span className="text-[10px] font-semibold text-slate-500 inline-flex items-center gap-0.5">
                        <Lock className="w-3 h-3" />
                        <span>ثابت</span>
                      </span>
                    </div>

                    <div
                      dir="ltr"
                      className="font-mono-num text-sm font-extrabold text-slate-900 text-left truncate"
                    >
                      {ex.formatted}
                    </div>

                    <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => void handleCopyBonus(ex.normalized, ex.formatted, 'number')}
                        className="flex-1 h-7 px-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center justify-center gap-1"
                      >
                        {numCopied ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span className="text-emerald-700">تم</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>نسخ</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyBonus(ex.normalized, exLink, 'link')}
                        className="flex-1 h-7 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                      >
                        {linkCopied ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span>تم</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="w-3 h-3" />
                            <span>رابط</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Inline Profile Photo, Display Name, 4-Digit PIN & Privacy / Away Greeting Triggers */}
      {!account.isGuest && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              className="h-9 px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-2 transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5 text-emerald-600" />
              <span>
                {profileOpen
                  ? 'إخفاء إعدادات الصورة والاسم والـ 4 أرقام'
                  : 'تعديل الصورة والاسم ووضع الأرقام الـ 4 السرية'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPrivacyOpen((v) => !v)}
              className={`h-9 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
                rejectAllCalls
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-slate-200 hover:bg-slate-50 text-slate-800'
              }`}
            >
              <Shield className="w-3.5 h-3.5 text-amber-600" />
              <span>
                {privacyOpen
                  ? 'إخفاء إعدادات الخصوصية والرد الصوتي'
                  : 'الخصوصية، الحظر، والرد الصوتي عند الغياب'}
              </span>
            </button>
          </div>

          {profileOpen && (
            <div className="grid md:grid-cols-2 gap-4 p-4 rounded-2xl bg-slate-50/90 border border-slate-200">
              {/* Form 1: Avatar + Display Name */}
              <form onSubmit={handleSaveProfile} className="space-y-3">
                <h4 className="text-xs font-bold text-slate-900">
                  1. الصورة الشخصية والاسم الظاهر
                </h4>

                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                    {editAvatar ? (
                      <img
                        src={editAvatar}
                        alt="معاينة الصورة"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="w-5 h-5 text-slate-400" />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-8 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>رفع صورة</span>
                    </button>

                    {editAvatar && (
                      <button
                        type="button"
                        onClick={() => setEditAvatar('')}
                        className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-semibold text-rose-700 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>حذف</span>
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    الاسم الظاهر
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="أدخل اسمك هنا"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>

                {profileFeedback && (
                  <p
                    className={`text-xs font-medium ${
                      profileFeedback.type === 'ok' ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {profileFeedback.text}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingProfile || !editName.trim()}
                  className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {savingProfile ? 'جاري الحفظ...' : 'حفظ الاسم والصورة'}
                </button>
              </form>

              {/* Form 2: 4-Digit Secret PIN */}
              <form onSubmit={handleSavePin} className="space-y-3">
                <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
                  <span>
                    {account.authMode === 'pin'
                      ? '2. تغيير الأرقام السرية الأربعة'
                      : '2. وضع 4 أرقام سرية للتعرف عليك'}
                  </span>
                </h4>

                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {account.authMode === 'pin'
                    ? 'استخدم هذا النموذج لتغيير الأرقام الـ 4 الخاصة بحفظ واستعادة رقمك.'
                    : 'يمكنك تعيين 4 أرقام سرية لتثبيت هذا الرقم باسمك والعودة إليه من أي جهاز.'}
                </p>

                {account.authMode === 'pin' && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      الأرقام الأربعة الحالية
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      dir="ltr"
                      value={currentPin}
                      onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-mono-num text-base tracking-[0.4em] text-center text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {account.authMode === 'pin' ? 'الأرقام الأربعة الجديدة' : 'الأرقام الأربعة السرية'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    dir="ltr"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-mono-num text-base tracking-[0.4em] text-center text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                </div>

                {pinFeedback && (
                  <p
                    className={`text-xs font-medium ${
                      pinFeedback.type === 'ok' ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {pinFeedback.text}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={
                    savingPin ||
                    newPin.length !== 4 ||
                    (account.authMode === 'pin' && currentPin.length !== 4)
                  }
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
                >
                  {savingPin
                    ? 'جاري التحديث...'
                    : account.authMode === 'pin'
                      ? 'تحديث الأرقام السرية'
                      : 'تثبيت الـ 4 أرقام السرية'}
                </button>
              </form>
            </div>
          )}

          {/* Privacy, Reject-All-Calls, Away Voice Greeting & Block List */}
          {privacyOpen && (
            <form
              onSubmit={handleSavePrivacy}
              className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div>
                  <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <PhoneOff className="w-3.5 h-3.5 text-amber-600" />
                    <span>عدم استقبال المكالمات من الجميع (وضع عدم الإزعاج)</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    عند التفعيل لن يرن هاتفك لأي متصل، وسيظهر له ردك الصوتي المسجل أو التقني مع إمكانية ترك فويس.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rejectAllCalls}
                    onChange={(e) => setRejectAllCalls(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span className="text-xs font-bold text-slate-800">
                    {rejectAllCalls ? 'مفعّل' : 'متاح لاستقبال المكالمات'}
                  </span>
                </label>
              </div>

              {/* Away Voice Greeting Mode */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Voicemail className="w-3.5 h-3.5 text-emerald-600" />
                  <span>الرسالة الصوتية عند عدم الرد أو الانشغال أو الإلغاء</span>
                </h4>

                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'none', label: 'بدون رسالة مخصصة' },
                      { id: 'tts', label: 'نص بصوت تقني عربي' },
                      { id: 'recorded', label: 'تسجيل صوتي بصوتي' },
                    ] as Array<{ id: AwayGreetingMode; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAwayMode(opt.id)}
                      className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                        awayMode === opt.id
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {awayMode === 'tts' && (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      maxLength={240}
                      value={awayText}
                      onChange={(e) => setAwayText(e.target.value)}
                      placeholder={DEFAULT_AWAY_TEXT}
                      className="w-full p-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-emerald-600"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => speakArabicAwayGreeting(awayText)}
                        className="h-8 px-3 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>سماع الصوت التقني</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAwayText(DEFAULT_AWAY_TEXT)}
                        className="h-8 px-2.5 rounded-lg text-[11px] font-medium text-slate-500 hover:text-slate-800"
                      >
                        استعادة النص الافتراضي
                      </button>
                    </div>
                  </div>
                )}

                {awayMode === 'recorded' && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-slate-500">
                      سجّل بصوتك الرسالة التي سيسمعها المتصل عند عدم ردك، ويمكنك الاستماع إليها أو حذفها وإعادة التسجيل:
                    </p>
                    <VoiceRecorderControl
                      dark={false}
                      initialAudioUrl={awayAudio || undefined}
                      onAudioReady={(dataUrl) => setAwayAudio(dataUrl)}
                      onClear={() => setAwayAudio('')}
                    />
                  </div>
                )}
              </div>

              {/* Blocked Numbers Manager */}
              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Ban className="w-3.5 h-3.5 text-rose-600" />
                  <span>الأرقام المحظورة ({blockedList.length})</span>
                </h4>

                <div className="flex items-center gap-2">
                  <input
                    type="tel"
                    dir="ltr"
                    value={blockInput}
                    onChange={(e) => setBlockInput(normalizePhoneDigits(e.target.value))}
                    placeholder="أدخل رقماً لحظره (+970...)"
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono-num text-xs text-left focus:outline-none focus:border-rose-500"
                  />
                  <button
                    type="button"
                    onClick={() => void handleQuickBlock()}
                    disabled={blockInput.length < 6}
                    className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-semibold"
                  >
                    حظر الرقم
                  </button>
                </div>

                {blockedList.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {blockedList.map((num) => (
                      <span
                        key={num}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-xs text-slate-800 font-mono-num"
                      >
                        <span dir="ltr">{num}</span>
                        <button
                          type="button"
                          onClick={() => void onToggleBlockNumber(num)}
                          className="text-rose-600 hover:text-rose-800 text-[11px] font-bold"
                        >
                          فك الحظر
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {privacyFeedback && (
                <p
                  className={`text-xs font-medium ${
                    privacyFeedback.type === 'ok' ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {privacyFeedback.text}
                </p>
              )}

              <button
                type="submit"
                disabled={savingPrivacy}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {savingPrivacy ? 'جاري الحفظ...' : 'حفظ إعدادات الخصوصية والرد الصوتي'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Bottom Utility Actions */}
      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isLocked}
            onClick={onEchoTest}
            className="h-9 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-45 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <PhoneCall className="w-3.5 h-3.5 text-emerald-600" />
            <span>اختبار الصوت</span>
          </button>

          {typeof Notification !== 'undefined' && notifStatus !== 'granted' && (
            <button
              type="button"
              onClick={() => void handleEnableNotifications()}
              className="h-9 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Bell className="w-3.5 h-3.5 text-amber-600" />
              <span>تفعيل تنبيهات الرنين</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!account.isGuest && !account.isGolden && (
            <button
              type="button"
              onClick={onEditNumber}
              className="h-9 px-3 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>اختيار رقم جديد (${goldenPriceUsd})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void onSignOut()}
            className="h-9 px-3 rounded-lg text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{account.isGuest ? 'إنهاء الخط التجريبي' : 'تسجيل الخروج'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
