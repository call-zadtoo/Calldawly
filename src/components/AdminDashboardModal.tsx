import type { User } from 'firebase/auth';
import {
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Ban,
  Check,
  Clock,
  Crown,
  DollarSign,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  COUNTRIES,
  EXPIRED_GRACE_MS,
  detectCountryFromDigits,
  normalizePhoneDigits,
} from '../data/countries.ts';
import { auth, db, googleProvider } from '../firebase.ts';
import type {
  AdminMemberRecord,
  ExtraLineRecord,
  GoldenUpgradeRequest,
  LineTier,
  PaymentMethodsConfig,
  UserLineAccount,
} from '../types.ts';

interface AdminDashboardModalProps {
  open: boolean;
  firebaseUser: User | null;
  account: UserLineAccount | null;
  liveOnlineCount: number;
  paymentConfig: PaymentMethodsConfig;
  onPaymentConfigSaved: () => Promise<void>;
  onRestoreWithPin: (params: {
    normalized: string;
    pin4: string;
    countryCode?: string;
  }) => Promise<void>;
  onOpenReserveNumber: () => void;
  onSignOutAccount: () => Promise<void>;
  onClose: () => void;
}

export function MessengerLogoIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="zadtooClassicBuddyHead" x1="10" y1="3" x2="18" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60D3FF" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
        <linearGradient id="zadtooClassicBuddyBody" x1="7" y1="13" x2="21" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="55%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
      </defs>
      {/* Classic single Messenger buddy silhouette (one head + one torso) */}
      <circle cx="14" cy="7.5" r="4.3" fill="url(#zadtooClassicBuddyHead)" />
      <path
        d="M6.4 22.8C6.4 17.7 9.8 14.1 14 14.1C18.2 14.1 21.6 17.7 21.6 22.8C21.6 24.1 20.6 25 19.2 25H8.8C7.4 25 6.4 24.1 6.4 22.8Z"
        fill="url(#zadtooClassicBuddyBody)"
      />
      <path
        d="M11.6 15.2L14 17.7L16.4 15.2"
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AdminDashboardModal({
  open,
  firebaseUser,
  account,
  liveOnlineCount,
  paymentConfig,
  onPaymentConfigSaved,
  onRestoreWithPin,
  onOpenReserveNumber,
  onSignOutAccount,
  onClose,
}: AdminDashboardModalProps) {
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);
  const [checkingRole, setCheckingRole] = useState(false);

  const [activeTab, setActiveTab] = useState<'stats' | 'members' | 'requests' | 'payments'>(
    'stats'
  );

  // Parallel Login Card 1: Reserved Mobile Number + 4-Digit PIN
  const [pinCountryCode, setPinCountryCode] = useState('PS');
  const [pinPhoneInput, setPinPhoneInput] = useState('');
  const [pinCodeInput, setPinCodeInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSubmitting, setPinSubmitting] = useState(false);

  // Parallel Login Card 2: Google OR Email/Password
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [members, setMembers] = useState<AdminMemberRecord[]>([]);
  const [requests, setRequests] = useState<GoldenUpgradeRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Payment config draft state
  const [cfgPrice, setCfgPrice] = useState(String(paymentConfig.goldenPriceUsd));
  const [cfgInstapay, setCfgInstapay] = useState(paymentConfig.instapay);
  const [cfgWallet, setCfgWallet] = useState(paymentConfig.wallet);
  const [cfgUsdt, setCfgUsdt] = useState(paymentConfig.usdt);
  const [cfgBank, setCfgBank] = useState(paymentConfig.bank);
  const [cfgNotes, setCfgNotes] = useState(paymentConfig.notes || '');
  const [savingCfg, setSavingCfg] = useState(false);

  const [adminClock, setAdminClock] = useState(() =>
    new Date().toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  );

  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => {
      setAdminClock(
        new Date().toLocaleTimeString('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [open]);

  // Verify privileged session strictly server-side (never embeds admin email in frontend bundle)
  useEffect(() => {
    let cancelled = false;
    if (!firebaseUser || !firebaseUser.emailVerified) {
      setIsAuthorizedAdmin(false);
      return;
    }

    const verifySession = async () => {
      setCheckingRole(true);
      try {
        const token = await firebaseUser.getIdToken();
        const res = await fetch('/api/admin/session', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          if (!cancelled) setIsAuthorizedAdmin(false);
          return;
        }
        const data = (await res.json()) as { isAdmin?: boolean };
        if (!cancelled) setIsAuthorizedAdmin(Boolean(data.isAdmin));
      } catch {
        if (!cancelled) setIsAuthorizedAdmin(false);
      } finally {
        if (!cancelled) setCheckingRole(false);
      }
    };

    void verifySession();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  useEffect(() => {
    setCfgPrice(String(paymentConfig.goldenPriceUsd));
    setCfgInstapay(paymentConfig.instapay);
    setCfgWallet(paymentConfig.wallet);
    setCfgUsdt(paymentConfig.usdt);
    setCfgBank(paymentConfig.bank);
    setCfgNotes(paymentConfig.notes || '');
  }, [paymentConfig]);

  const fetchAdminData = useCallback(async () => {
    if (!isAuthorizedAdmin) return;
    setLoadingData(true);
    setStatusNotice(null);
    try {
      const [usersSnap, pinSnap, reqSnap] = await Promise.all([
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'pinAccounts')),
        getDocs(collection(db, 'goldenRequests')),
      ]);

      const mergedMembers: AdminMemberRecord[] = [];

      usersSnap.forEach((d) => {
        const data = d.data() as {
          normalized?: string;
          formatted?: string;
          countryCode?: string;
          displayName?: string;
          isGolden?: boolean;
          goldenExpiresAt?: string;
          lineTier?: LineTier;
          trialExpiresAtMs?: number;
          graceUntilMs?: number;
          pendingHoldExpiresAtMs?: number;
          purged?: boolean;
          pendingNormalized?: string;
          pendingFormatted?: string;
          banned?: boolean;
          extraLines?: ExtraLineRecord[];
          createdAt?: { toMillis?: () => number };
        };
        if (!data.normalized) return;
        mergedMembers.push({
          id: d.id,
          collectionType: 'users',
          normalized: data.normalized,
          formatted: data.formatted || `+${data.normalized}`,
          countryCode: data.countryCode || '',
          displayName: data.displayName || 'مستخدم Google',
          isGolden: Boolean(data.isGolden),
          goldenExpiresAt: data.goldenExpiresAt,
          lineTier: data.lineTier,
          trialExpiresAtMs: data.trialExpiresAtMs,
          graceUntilMs: data.graceUntilMs,
          pendingHoldExpiresAtMs: data.pendingHoldExpiresAtMs,
          purged: Boolean(data.purged),
          pendingNormalized: data.pendingNormalized,
          pendingFormatted: data.pendingFormatted,
          banned: Boolean(data.banned),
          active: true,
          extraLines: Array.isArray(data.extraLines) ? data.extraLines : [],
          createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : 0,
        });
      });

      pinSnap.forEach((d) => {
        const data = d.data() as {
          normalized?: string;
          formatted?: string;
          countryCode?: string;
          displayName?: string;
          isGolden?: boolean;
          goldenExpiresAt?: string;
          lineTier?: LineTier;
          trialExpiresAtMs?: number;
          graceUntilMs?: number;
          pendingHoldExpiresAtMs?: number;
          purged?: boolean;
          pendingNormalized?: string;
          pendingFormatted?: string;
          banned?: boolean;
          active?: boolean;
          extraLines?: ExtraLineRecord[];
          createdAt?: { toMillis?: () => number };
        };
        if (!data.normalized) return;
        mergedMembers.push({
          id: d.id,
          collectionType: 'pinAccounts',
          normalized: data.normalized,
          formatted: data.formatted || `+${data.normalized}`,
          countryCode: data.countryCode || '',
          displayName: data.displayName || 'مستخدم PIN',
          isGolden: Boolean(data.isGolden),
          goldenExpiresAt: data.goldenExpiresAt,
          lineTier: data.lineTier,
          trialExpiresAtMs: data.trialExpiresAtMs,
          graceUntilMs: data.graceUntilMs,
          pendingHoldExpiresAtMs: data.pendingHoldExpiresAtMs,
          purged: Boolean(data.purged),
          pendingNormalized: data.pendingNormalized,
          pendingFormatted: data.pendingFormatted,
          banned: Boolean(data.banned),
          active: data.active !== false,
          extraLines: Array.isArray(data.extraLines) ? data.extraLines : [],
          createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : 0,
        });
      });

      mergedMembers.sort((a, b) => b.createdAtMs - a.createdAtMs);
      setMembers(mergedMembers);

      const loadedRequests: GoldenUpgradeRequest[] = reqSnap.docs
        .map((d) => {
          const r = d.data() as {
            normalized: string;
            formatted: string;
            displayName: string;
            accountType: 'google' | 'pin';
            accountId: string;
            paymentMethod: GoldenUpgradeRequest['paymentMethod'];
            paymentRef: string;
            amountUsd: number;
            status: GoldenUpgradeRequest['status'];
            expiresAt?: string;
            replacesNormalized?: string;
            pendingCountryCode?: string;
            pendingDialCode?: string;
            pendingPinLookupProof?: string;
            pendingPinLockProof?: string;
            pendingPinVerifyHash?: string;
            createdAt?: { toMillis?: () => number };
            updatedAt?: { toMillis?: () => number };
          };
          return {
            id: d.id,
            normalized: r.normalized,
            formatted: r.formatted,
            displayName: r.displayName,
            accountType: r.accountType,
            accountId: r.accountId,
            paymentMethod: r.paymentMethod,
            paymentRef: r.paymentRef,
            amountUsd: r.amountUsd,
            status: r.status,
            expiresAt: r.expiresAt,
            replacesNormalized: r.replacesNormalized,
            pendingCountryCode: r.pendingCountryCode,
            pendingDialCode: r.pendingDialCode,
            pendingPinLookupProof: r.pendingPinLookupProof,
            pendingPinLockProof: r.pendingPinLockProof,
            pendingPinVerifyHash: r.pendingPinVerifyHash,
            createdAt: r.createdAt?.toMillis ? r.createdAt.toMillis() : Date.now(),
            updatedAt: r.updatedAt?.toMillis ? r.updatedAt.toMillis() : Date.now(),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);

      setRequests(loadedRequests);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'تعذر تحميل البيانات.');
    } finally {
      setLoadingData(false);
    }
  }, [isAuthorizedAdmin]);

  useEffect(() => {
    if (open && isAuthorizedAdmin) {
      void fetchAdminData();
    }
  }, [fetchAdminData, isAuthorizedAdmin, open]);

  if (!open) return null;

  const handlePinLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    setPinSubmitting(true);
    try {
      await onRestoreWithPin({
        normalized: pinPhoneInput,
        pin4: pinCodeInput,
        countryCode: pinCountryCode,
      });
      setPinCodeInput('');
      onClose();
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'الرقم أو كلمة السر غير صحيحة.');
    } finally {
      setPinSubmitting(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSigningIn(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, emailInput.trim(), passwordInput);
      setPasswordInput('');
      const token = await cred.user.getIdToken();
      const res = await fetch('/api/admin/session', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = res.ok ? ((await res.json()) as { isAdmin?: boolean }) : { isAdmin: false };
      if (!data.isAdmin) {
        onClose();
      }
    } catch {
      setAuthError('بيانات البريد الإلكتروني أو كلمة المرور غير صحيحة، أو استخدم الدخول عبر Google.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleLogin = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const token = await cred.user.getIdToken();
      const res = await fetch('/api/admin/session', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = res.ok ? ((await res.json()) as { isAdmin?: boolean }) : { isAdmin: false };
      if (!data.isAdmin) {
        onClose();
      }
    } catch {
      setAuthError('لم يكتمل تسجيل الدخول بحساب Google. تأكد من السماح بالنوافذ المنبثقة.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleToggleBan = async (member: AdminMemberRecord) => {
    const nextBanned = !member.banned;
    const allNumbers = [member.normalized, ...(member.extraLines || []).map((e) => e.normalized)];
    try {
      await updateDoc(doc(db, member.collectionType, member.id), {
        banned: nextBanned,
        updatedAt: serverTimestamp(),
      });
      await Promise.all(
        allNumbers.map((num) =>
          setDoc(
            doc(db, 'linePublicMeta', num),
            {
              displayName: member.displayName,
              banned: nextBanned,
              isGolden: member.isGolden,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          )
        )
      );
      if (nextBanned && firebaseUser) {
        const token = await firebaseUser.getIdToken();
        await Promise.all(
          allNumbers.map((num) =>
            fetch('/api/admin/disconnect-line', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
                'X-Requested-With': 'XMLHttpRequest',
              },
              body: JSON.stringify({ normalized: num }),
            }).catch(() => {})
          )
        );
      }
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, banned: nextBanned } : m))
      );
      setStatusNotice(nextBanned ? `تم حجب الخط ${member.formatted}` : `تم فك الحجب عن ${member.formatted}`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'تعذر تعديل حالة الحجب.');
    }
  };

  const handleToggleGolden = async (member: AdminMemberRecord, customDate?: string) => {
    const nextGolden = customDate !== undefined ? true : !member.isGolden;
    const defaultExpiry = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const nextExpires = nextGolden
      ? customDate || member.goldenExpiresAt || defaultExpiry
      : '';
    const parsedExpiryMs =
      nextGolden && nextExpires ? Date.parse(`${nextExpires.slice(0, 10)}T23:59:59.999Z`) : 0;
    const bonusHoldUntilMs =
      nextGolden && !Number.isNaN(parsedExpiryMs) && parsedExpiryMs > 0 ? parsedExpiryMs : 0;

    try {
      await updateDoc(doc(db, member.collectionType, member.id), {
        isGolden: nextGolden,
        goldenExpiresAt: nextExpires,
        lineTier: nextGolden ? 'golden' : 'free_trial',
        purged: false,
        updatedAt: serverTimestamp(),
      });
      await setDoc(
        doc(db, 'lineLocks', member.normalized),
        {
          holdKind: 'none',
          holdUntilMs: 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await setDoc(
        doc(db, 'lineDirectory', member.normalized),
        {
          active: true,
          holdKind: 'none',
          holdUntilMs: 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await setDoc(
        doc(db, 'linePublicMeta', member.normalized),
        {
          displayName: member.displayName,
          isGolden: nextGolden,
          goldenExpiresAt: nextExpires,
          banned: member.banned,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      // Sync all Golden bonus numbers' expiration / renewal alongside the membership
      const extras = member.extraLines || [];
      if (extras.length > 0) {
        await Promise.all(
          extras.flatMap((ex) => [
            setDoc(
              doc(db, 'lineLocks', ex.normalized),
              {
                active: nextGolden,
                holdKind: nextGolden ? 'golden_bonus' : 'none',
                holdUntilMs: bonusHoldUntilMs,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ).catch(() => {}),
            setDoc(
              doc(db, 'lineDirectory', ex.normalized),
              {
                active: nextGolden,
                holdKind: nextGolden ? 'golden_bonus' : 'none',
                holdUntilMs: bonusHoldUntilMs,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ).catch(() => {}),
            setDoc(
              doc(db, 'linePublicMeta', ex.normalized),
              {
                displayName: member.displayName,
                isGolden: nextGolden,
                goldenExpiresAt: nextExpires,
                banned: member.banned,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ).catch(() => {}),
          ])
        );
        if (!nextGolden && firebaseUser) {
          const token = await firebaseUser.getIdToken();
          await Promise.all(
            extras.map((ex) =>
              fetch('/api/admin/disconnect-line', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                  'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({ normalized: ex.normalized }),
              }).catch(() => {})
            )
          );
        }
      }

      setMembers((prev) =>
        prev.map((m) =>
          m.id === member.id
            ? {
                ...m,
                isGolden: nextGolden,
                goldenExpiresAt: nextExpires,
                lineTier: nextGolden ? 'golden' : 'free_trial',
              }
            : m
        )
      );
      setStatusNotice('تم تحديث صلاحية العضوية الذهبية وتاريخ الانتهاء ومزامنة أرقامها الإضافية.');
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'تعذر تحديث العضوية الذهبية.');
    }
  };

  const handleDeleteMember = async (member: AdminMemberRecord) => {
    const allNumbers = [member.normalized, ...(member.extraLines || []).map((e) => e.normalized)];
    try {
      if (firebaseUser) {
        const token = await firebaseUser.getIdToken();
        await Promise.all(
          allNumbers.map((num) =>
            fetch('/api/admin/disconnect-line', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
                'X-Requested-With': 'XMLHttpRequest',
              },
              body: JSON.stringify({ normalized: num }),
            }).catch(() => {})
          )
        );
      }

      const pinLookupCleanups: Promise<unknown>[] = [];
      if (member.collectionType === 'pinAccounts') {
        for (const num of allNumbers) {
          pinLookupCleanups.push(
            getDocs(query(collection(db, 'pinLookup'), where('normalized', '==', num)))
              .then((snap) =>
                Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})))
              )
              .catch(() => {})
          );
        }
      }

      await Promise.all([
        deleteDoc(doc(db, member.collectionType, member.id)),
        ...allNumbers.flatMap((num) => [
          deleteDoc(doc(db, 'lineLocks', num)).catch(() => {}),
          deleteDoc(doc(db, 'lineDirectory', num)).catch(() => {}),
          deleteDoc(doc(db, 'linePublicMeta', num)).catch(() => {}),
        ]),
        ...pinLookupCleanups,
      ]);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      setStatusNotice(`تم حذف العضو وتحرير الرقم ${member.formatted}`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'تعذر حذف العضو.');
    }
  };

  const handleReviewGoldenRequest = async (
    req: GoldenUpgradeRequest,
    decision: 'approved' | 'rejected'
  ) => {
    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    try {
      await updateDoc(doc(db, 'goldenRequests', req.id), {
        status: decision,
        expiresAt: decision === 'approved' ? expiresAt : '',
        updatedAt: serverTimestamp(),
      });

      if (decision === 'approved') {
        const targetCollection = req.accountType === 'pin' ? 'pinAccounts' : 'users';
        const hasRealAccount = Boolean(req.accountId && !req.accountId.startsWith('guest_'));

        if (req.replacesNormalized && hasRealAccount) {
          // 1. Place old number on 30-day locked hold so nobody can claim it immediately
          const thirtyDayHoldUntilMs = Date.now() + EXPIRED_GRACE_MS;
          await Promise.all([
            setDoc(
              doc(db, 'lineLocks', req.replacesNormalized),
              {
                active: true,
                holdKind: 'replaced_hold',
                holdUntilMs: thirtyDayHoldUntilMs,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ),
            setDoc(
              doc(db, 'lineDirectory', req.replacesNormalized),
              {
                active: true,
                ownerType: req.accountType,
                holdKind: 'replaced_hold',
                holdUntilMs: thirtyDayHoldUntilMs,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ),
            setDoc(
              doc(db, 'linePublicMeta', req.replacesNormalized),
              {
                isGolden: false,
                goldenExpiresAt: '',
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ),
          ]);

          if (firebaseUser) {
            const token = await firebaseUser.getIdToken();
            await fetch('/api/admin/disconnect-line', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
                'X-Requested-With': 'XMLHttpRequest',
              },
              body: JSON.stringify({ normalized: req.replacesNormalized }),
            }).catch(() => {});
          }

          // 2. If PIN account, deactivate old pinLookup & activate new pinLookup
          if (req.accountType === 'pin') {
            const oldLookups = await getDocs(
              query(collection(db, 'pinLookup'), where('normalized', '==', req.replacesNormalized))
            );
            await Promise.all(
              oldLookups.docs.map((d) =>
                updateDoc(d.ref, {
                  active: false,
                  updatedAt: serverTimestamp(),
                })
              )
            );

            if (req.pendingPinLookupProof) {
              const lookupRef = doc(db, 'pinLookup', req.pendingPinLookupProof);
              const existingLookup = await getDoc(lookupRef);
              if (existingLookup.exists()) {
                await updateDoc(lookupRef, {
                  accountId: req.accountId,
                  active: true,
                  updatedAt: serverTimestamp(),
                });
              } else {
                await setDoc(lookupRef, {
                  accountId: req.accountId,
                  normalized: req.normalized,
                  active: true,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }

          // 3. Activate new number lock/directory/meta + update account record
          const detected = detectCountryFromDigits(req.normalized);
          const nextCountryCode = req.pendingCountryCode || detected?.code || '';
          const nextDialCode = req.pendingDialCode || detected?.dialCode || '';

          const newLockUpdate: Record<string, unknown> = {
            ownerUid: req.accountId,
            ownerType: req.accountType,
            active: true,
            holdKind: 'none',
            holdUntilMs: 0,
            updatedAt: serverTimestamp(),
          };
          if (req.accountType === 'pin' && req.pendingPinLockProof) {
            newLockUpdate.lockProof = req.pendingPinLockProof;
            newLockUpdate.proofEcho = '';
          }

          const accountUpdate: Record<string, unknown> = {
            normalized: req.normalized,
            formatted: req.formatted,
            isGolden: true,
            goldenExpiresAt: expiresAt,
            lineTier: 'golden',
            purged: false,
            pendingNormalized: '',
            pendingFormatted: '',
            pendingCountryCode: '',
            pendingDialCode: '',
            pendingHoldUntilMs: 0,
            updatedAt: serverTimestamp(),
          };
          if (nextCountryCode) accountUpdate.countryCode = nextCountryCode;
          if (nextDialCode) accountUpdate.dialCode = nextDialCode;
          if (req.accountType === 'pin' && req.pendingPinVerifyHash) {
            accountUpdate.verifyHash = req.pendingPinVerifyHash;
          }

          await Promise.all([
            setDoc(doc(db, 'lineLocks', req.normalized), newLockUpdate, { merge: true }),
            setDoc(
              doc(db, 'lineDirectory', req.normalized),
              {
                active: true,
                ownerType: req.accountType,
                holdKind: 'none',
                holdUntilMs: 0,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ),
            setDoc(
              doc(db, 'linePublicMeta', req.normalized),
              {
                displayName: req.displayName,
                isGolden: true,
                goldenExpiresAt: expiresAt,
                banned: false,
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ),
            updateDoc(doc(db, targetCollection, req.accountId), accountUpdate),
          ]);

          setMembers((prev) =>
            prev.map((m) =>
              m.id === req.accountId
                ? {
                    ...m,
                    normalized: req.normalized,
                    formatted: req.formatted,
                    countryCode: nextCountryCode || m.countryCode,
                    isGolden: true,
                    goldenExpiresAt: expiresAt,
                    lineTier: 'golden',
                    purged: false,
                    pendingNormalized: undefined,
                    pendingFormatted: undefined,
                  }
                : m
            )
          );
        } else {
          // Direct upgrade or pending_payment activation (no replacement)
          const matched = members.find(
            (m) => m.normalized === req.normalized || (hasRealAccount && m.id === req.accountId)
          );
          if (matched) {
            await handleToggleGolden(matched, expiresAt);
          } else {
            if (hasRealAccount) {
              await updateDoc(doc(db, targetCollection, req.accountId), {
                isGolden: true,
                goldenExpiresAt: expiresAt,
                lineTier: 'golden',
                purged: false,
                updatedAt: serverTimestamp(),
              }).catch(() => {});
            }
            await Promise.all([
              setDoc(
                doc(db, 'lineLocks', req.normalized),
                {
                  holdKind: 'none',
                  holdUntilMs: 0,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              ),
              setDoc(
                doc(db, 'lineDirectory', req.normalized),
                {
                  active: true,
                  holdKind: 'none',
                  holdUntilMs: 0,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              ),
              setDoc(
                doc(db, 'linePublicMeta', req.normalized),
                {
                  displayName: req.displayName,
                  isGolden: true,
                  goldenExpiresAt: expiresAt,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              ),
            ]);
          }
        }
      }

      setRequests((prev) =>
        prev.map((r) =>
          r.id === req.id
            ? { ...r, status: decision, expiresAt: decision === 'approved' ? expiresAt : undefined }
            : r
        )
      );
      setStatusNotice(
        decision === 'approved'
          ? req.replacesNormalized
            ? `تم تفعيل الرقم الجديد ${req.formatted} وتعليق الرقم السابق 30 يوماً`
            : `تمت الموافقة وتفعيل العضوية الذهبية لـ ${req.formatted}`
          : 'تم رفض طلب الترقية.'
      );
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'تعذر تحديث حالة الطلب.');
    }
  };

  const handleSavePaymentConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCfg(true);
    setStatusNotice(null);
    try {
      const priceNum = Math.max(1, Math.min(1000, Number(cfgPrice) || 10));
      await setDoc(doc(db, 'appConfig', 'payments'), {
        goldenPriceUsd: priceNum,
        instapay: cfgInstapay.trim().slice(0, 160),
        wallet: cfgWallet.trim().slice(0, 160),
        usdt: cfgUsdt.trim().slice(0, 160),
        bank: cfgBank.trim().slice(0, 240),
        notes: cfgNotes.trim().slice(0, 300),
        updatedAt: serverTimestamp(),
      });
      await onPaymentConfigSaved();
      setStatusNotice('تم حفظ وتحديث بيانات المدفوعات البنكية والمحافظ بنجاح.');
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'تعذر حفظ إعدادات الدفع.');
    } finally {
      setSavingCfg(false);
    }
  };

  const filteredMembers = members.filter((m) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      m.normalized.includes(q) ||
      m.formatted.toLowerCase().includes(q) ||
      m.displayName.toLowerCase().includes(q)
    );
  });

  const goldenCount = members.filter((m) => m.isGolden).length;
  const bannedCount = members.filter((m) => m.banned).length;
  const pendingReqCount = requests.filter((r) => r.status === 'pending').length;
  const approvedRevenueUsd = requests
    .filter((r) => r.status === 'approved')
    .reduce((sum, r) => sum + (r.amountUsd || 0), 0);

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
    >
      <div className="w-full max-w-4xl max-h-[90vh] rounded-2xl bg-white border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {isAuthorizedAdmin ? (
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : (
              <MessengerLogoIcon className="w-6 h-6 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <h3 className="text-sm sm:text-base font-bold truncate">
                {isAuthorizedAdmin
                  ? 'لوحة الإدارة — زاد (ZADTOO)'
                  : account || firebaseUser
                    ? 'حسابي — زاد (ZADTOO)'
                    : 'تسجيل الدخول والانضمام — زاد (ZADTOO)'}
              </h3>
              {isAuthorizedAdmin && firebaseUser?.email ? (
                <p dir="ltr" className="text-[11px] text-slate-400 font-mono-num text-right truncate">
                  {firebaseUser.email}
                </p>
              ) : account || firebaseUser ? (
                <p className="text-[11px] text-emerald-400 truncate">
                  أنت مسجل الدخول حالياً
                </p>
              ) : (
                <p className="text-[11px] text-slate-400 truncate">
                  ادخل برقم موبايلك المحجوز أو بحساب Google للوصول لخطك ورسائلك
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق النافذة"
              className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
              <span>إغلاق</span>
            </button>
          </div>
        </div>

        {/* Body */}
        {!isAuthorizedAdmin ? (
          <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
            {checkingRole && (
              <div className="px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 text-center">
                جاري التحقق من الحساب...
              </div>
            )}

            {/* When signed in: hide all login forms and show ONLY compact Logout + Continue controls */}
            {account || firebaseUser ? (
              <div className="p-5 rounded-2xl bg-emerald-50/80 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Phone className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-emerald-950 truncate">
                      {account
                        ? `متصل حالياً بالخط: ${account.displayName}`
                        : `مسجل الدخول بحساب: ${firebaseUser?.displayName || firebaseUser?.email}`}
                    </div>
                    {account && (
                      <div dir="ltr" className="font-mono-num text-sm font-extrabold text-emerald-800 text-right">
                        {account.formatted}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {account ? (
                    <button
                      type="button"
                      onClick={onClose}
                      className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>متابعة للهاتف</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenReserveNumber();
                      }}
                      className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                    >
                      حجز رقم جديد
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void onSignOutAccount()}
                    title="تسجيل الخروج"
                    className="h-10 px-3.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>تسجيل الخروج</span>
                  </button>
                </div>
              </div>
            ) : (
              /* Parallel Two-Column Login & Register Cards (shown ONLY when signed out) */
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              {/* Column 1: Mobile Number + 4-Digit PIN */}
              <form
                onSubmit={handlePinLoginSubmit}
                className="p-5 rounded-2xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-4"
              >
                <div className="space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <Smartphone className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        الدخول برقم الموبايل المحجوز
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        أدخل رقمك الدولي وكلمة السر المكونة من 4 أرقام
                      </p>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      الدولة والمقدمة
                    </label>
                    <select
                      value={pinCountryCode}
                      onChange={(e) => setPinCountryCode(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-emerald-600"
                    >
                      {COUNTRIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.flag} {c.nameAr} ({c.dialCode})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      رقم الموبايل المحجوز
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      dir="ltr"
                      required
                      value={pinPhoneInput}
                      onChange={(e) => setPinPhoneInput(normalizePhoneDigits(e.target.value))}
                      placeholder="599151222 أو 970599151222"
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-mono-num text-sm text-left focus:outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                      <KeyRound className="w-3.5 h-3.5 text-emerald-600" />
                      <span>كلمة السر (4 أرقام)</span>
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      pattern="\d{4}"
                      maxLength={4}
                      dir="ltr"
                      required
                      value={pinCodeInput}
                      onChange={(e) =>
                        setPinCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                      placeholder="••••"
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white font-mono-num text-lg tracking-[0.45em] text-center focus:outline-none focus:border-emerald-600"
                    />
                  </div>

                  {pinError && <p className="text-xs text-rose-600 font-semibold">{pinError}</p>}
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="submit"
                    disabled={pinSubmitting || pinPhoneInput.length < 6 || pinCodeInput.length !== 4}
                    className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Unlock className="w-4 h-4" />
                    <span>{pinSubmitting ? 'جاري التحقق...' : 'دخول برقم الموبايل'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenReserveNumber();
                    }}
                    className="w-full h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors"
                  >
                    عضو جديد؟ احجز رقمك الدولي الآن
                  </button>
                </div>
              </form>

              {/* Column 2: Google Sign-In OR Email/Password */}
              <div className="p-5 rounded-2xl border border-slate-200 bg-white flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                      <LogIn className="w-4 h-4 text-sky-400" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        الدخول عبر Google أو البريد
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        دخول وتسجيل سريع لجميع الأعضاء والإدارة
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={() => void handleGoogleLogin()}
                    className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <LogIn className="w-4 h-4 text-emerald-400" />
                    <span>{signingIn ? 'جاري الفتح...' : 'متابعة عبر حساب Google'}</span>
                  </button>

                  <div className="relative flex py-1 items-center">
                    <div className="flex-grow border-t border-slate-200" />
                    <span className="shrink mx-3 text-[11px] text-slate-400">
                      أو بالبريد وكلمة المرور
                    </span>
                    <div className="flex-grow border-t border-slate-200" />
                  </div>

                  <form id="unified-email-login-form" onSubmit={handleEmailLogin} className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        البريد الإلكتروني
                      </label>
                      <input
                        type="email"
                        dir="ltr"
                        autoComplete="email"
                        required
                        value={emailInput}
                        onChange={(e) => setEmailInput(e.target.value)}
                        placeholder="name@example.com"
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm text-left focus:outline-none focus:border-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        كلمة المرور
                      </label>
                      <input
                        type="password"
                        dir="ltr"
                        autoComplete="current-password"
                        required
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder="••••••••"
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm text-left focus:outline-none focus:border-slate-900"
                      />
                    </div>

                    {authError && <p className="text-xs text-rose-600 font-semibold">{authError}</p>}

                    <button
                      type="submit"
                      disabled={signingIn}
                      className="w-full h-10 rounded-xl border border-slate-900 bg-slate-900/5 hover:bg-slate-900 hover:text-white text-slate-900 text-xs font-bold transition-colors"
                    >
                      {signingIn ? 'جاري الدخول...' : 'تسجيل الدخول بالبريد'}
                    </button>
                  </form>
                </div>
              </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col">
            {/* Admin Action Bar + Navigation Tabs */}
            <div className="px-4 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[11px] font-semibold text-slate-600 truncate">
                  إدارة خطوط المشتركين والمدفوعات
                </span>
                <span
                  dir="ltr"
                  className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-mono-num font-bold text-slate-700 tabular-nums shrink-0"
                >
                  {adminClock}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void fetchAdminData()}
                  className="h-8 px-2.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-semibold inline-flex items-center gap-1"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                  <span>تحديث</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAuthorizedAdmin(false);
                    void signOut(auth);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>خروج</span>
                </button>
              </div>
            </div>

            <div className="px-4 pt-3 border-b border-slate-200 flex flex-wrap gap-1.5 bg-slate-50 shrink-0">
              {(
                [
                  { id: 'stats', label: 'الإحصائيات' },
                  { id: 'members', label: `الأعضاء والخطوط (${members.length})` },
                  { id: 'requests', label: `طلبات الذهبية (${pendingReqCount})` },
                  { id: 'payments', label: 'المدفوعات البنكية' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2 rounded-t-xl text-xs font-bold border-b-2 transition-colors ${
                    activeTab === tab.id
                      ? 'border-emerald-600 bg-white text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {statusNotice && (
              <div className="mx-4 mt-3 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center justify-between">
                <span>{statusNotice}</span>
                <button
                  type="button"
                  onClick={() => setStatusNotice(null)}
                  className="text-emerald-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* TAB 1: STATS */}
              {activeTab === 'stats' && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Users className="w-4 h-4 text-emerald-600" />
                      <span>إجمالي الأعضاء</span>
                    </div>
                    <div className="mt-2 font-mono-num text-2xl font-extrabold text-slate-900 tabular-nums">
                      {members.length}
                    </div>
                    <div className="text-[11px] text-emerald-700 mt-1">
                      {liveOnlineCount} متصل الآن
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200">
                    <div className="flex items-center gap-2 text-xs text-amber-900">
                      <Crown className="w-4 h-4 text-amber-600" />
                      <span>الأرقام الذهبية الملكية</span>
                    </div>
                    <div className="mt-2 font-mono-num text-2xl font-extrabold text-amber-950 tabular-nums">
                      {goldenCount}
                    </div>
                    <div className="text-[11px] text-amber-800 mt-1">
                      {pendingReqCount} طلب بانتظار المراجعة
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200">
                    <div className="flex items-center gap-2 text-xs text-emerald-900">
                      <DollarSign className="w-4 h-4 text-emerald-600" />
                      <span>إجمالي المدفوعات المعتمدة</span>
                    </div>
                    <div dir="ltr" className="mt-2 font-mono-num text-2xl font-extrabold text-emerald-950 tabular-nums text-right">
                      ${approvedRevenueUsd}
                    </div>
                    <div className="text-[11px] text-emerald-800 mt-1">
                      سعر الاشتراك: ${paymentConfig.goldenPriceUsd}/سنة
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-rose-50/70 border border-rose-200">
                    <div className="flex items-center gap-2 text-xs text-rose-900">
                      <Ban className="w-4 h-4 text-rose-600" />
                      <span>الأعضاء المحجوبون</span>
                    </div>
                    <div className="mt-2 font-mono-num text-2xl font-extrabold text-rose-950 tabular-nums">
                      {bannedCount}
                    </div>
                    <div className="text-[11px] text-rose-700 mt-1">
                      حجب فوري من الاتصال والدخول
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: MEMBERS MANAGEMENT */}
              {activeTab === 'members' && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="ابحث بالرقم الدولي أو اسم العضو..."
                        className="w-full h-10 pr-9 pl-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    {filteredMembers.map((member) => (
                      <div
                        key={`${member.collectionType}-${member.id}`}
                        className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                          member.banned
                            ? 'bg-rose-50/60 border-rose-200'
                            : member.isGolden
                              ? 'bg-amber-50/50 border-amber-200'
                              : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {member.displayName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-600">
                              {member.collectionType === 'users' ? 'Google' : 'PIN'}
                            </span>
                            {member.isGolden ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold inline-flex items-center gap-1">
                                <Crown className="w-3 h-3" />
                                <span>ذهبي</span>
                              </span>
                            ) : member.purged ? (
                              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold">
                                مشطوب
                              </span>
                            ) : member.lineTier === 'pending_payment' ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                <span>حجز 3 أيام</span>
                              </span>
                            ) : member.trialExpiresAtMs && Date.now() > member.trialExpiresAtMs ? (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold inline-flex items-center gap-1">
                                <Lock className="w-3 h-3" />
                                <span>مغلق (انتهت الـ 7 أيام)</span>
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[10px] font-bold">
                                تجربة 7 أيام
                              </span>
                            )}
                            {member.banned && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
                                محجوب
                              </span>
                            )}
                          </div>
                          <div dir="ltr" className="font-mono-num text-xs text-slate-600 text-left">
                            {member.formatted}
                          </div>
                          {member.extraLines && member.extraLines.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <span className="text-[10px] font-bold text-amber-800">
                                أرقام ذهبية إضافية ({member.extraLines.length}/3):
                              </span>
                              {member.extraLines.map((ex) => (
                                <span
                                  key={ex.normalized}
                                  dir="ltr"
                                  className="px-1.5 py-0.5 rounded bg-amber-100/80 border border-amber-300 font-mono-num text-[10px] font-bold text-amber-950"
                                >
                                  {ex.formatted}
                                </span>
                              ))}
                            </div>
                          )}
                          {member.pendingFormatted && (
                            <div className="text-[11px] text-amber-700 font-semibold">
                              رقم بديل معلق (3 أيام):{' '}
                              <span dir="ltr" className="font-mono-num">
                                {member.pendingFormatted}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="date"
                            value={(member.goldenExpiresAt || '').slice(0, 10)}
                            onChange={(e) => {
                              if (e.target.value) {
                                void handleToggleGolden(member, e.target.value);
                              }
                            }}
                            title="تاريخ انتهاء العضوية الذهبية"
                            className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-[11px] font-mono-num"
                          />

                          <button
                            type="button"
                            onClick={() => void handleToggleGolden(member)}
                            className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                              member.isGolden
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-slate-100 hover:bg-amber-100 text-slate-700'
                            }`}
                          >
                            <Crown className="w-3 h-3" />
                            <span>{member.isGolden ? 'إلغاء الذهبية' : 'ترقية ذهبية'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleToggleBan(member)}
                            className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                              member.banned
                                ? 'bg-emerald-600 text-white'
                                : 'bg-amber-100 hover:bg-amber-200 text-amber-900'
                            }`}
                          >
                            <Ban className="w-3 h-3" />
                            <span>{member.banned ? 'فك الحجب' : 'حجب'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleDeleteMember(member)}
                            className="h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>حذف</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 3: GOLDEN PAYMENT REQUESTS */}
              {activeTab === 'requests' && (
                <div className="space-y-2.5">
                  {requests.length === 0 ? (
                    <p className="py-10 text-center text-xs text-slate-500">
                      لا توجد طلبات عضوية ذهبية حتى الآن.
                    </p>
                  ) : (
                    requests.map((req) => (
                      <div
                        key={req.id}
                        className="p-4 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {req.displayName}
                            </span>
                            <span dir="ltr" className="font-mono-num text-xs font-bold text-amber-700">
                              {req.formatted}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                req.status === 'approved'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : req.status === 'rejected'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {req.status === 'approved'
                                ? 'مقبول'
                                : req.status === 'rejected'
                                  ? 'مرفوض'
                                  : 'قيد المراجعة'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600">
                            الوسيلة: <strong>{req.paymentMethod}</strong> · المبلغ:{' '}
                            <strong dir="ltr">${req.amountUsd}</strong> · المرجع:{' '}
                            <span className="font-mono-num">{req.paymentRef}</span>
                          </div>
                          {req.replacesNormalized && (
                            <div className="text-[11px] font-semibold text-amber-800">
                              طلب تبديل رقم (من <span dir="ltr" className="font-mono-num">+{req.replacesNormalized}</span> مع تعليق القديم 30 يوماً)
                            </div>
                          )}
                          {req.expiresAt && (
                            <div className="text-[11px] text-emerald-700">
                              صالح حتى: <span dir="ltr">{req.expiresAt}</span>
                            </div>
                          )}
                        </div>

                        {req.status === 'pending' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleReviewGoldenRequest(req, 'approved')}
                              className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>موافقة وتفعيل الذهبية</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleReviewGoldenRequest(req, 'rejected')}
                              className="h-9 px-3 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 text-xs font-bold"
                            >
                              رفض
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 4: BANK & PAYMENT SETTINGS */}
              {activeTab === 'payments' && (
                <form onSubmit={handleSavePaymentConfig} className="space-y-4 max-w-xl">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      قيمة الاشتراك السنوي للعضوية الذهبية (USD)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      dir="ltr"
                      value={cfgPrice}
                      onChange={(e) => setCfgPrice(e.target.value)}
                      className="w-40 h-10 px-3 rounded-xl border border-slate-300 font-mono-num text-sm text-left"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      بيانات إنستا باي (InstaPay)
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={cfgInstapay}
                      onChange={(e) => setCfgInstapay(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      المحافظ الإلكترونية (أرقام المحافظ)
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={cfgWallet}
                      onChange={(e) => setCfgWallet(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      عنوان محفظة USDT (TRC20 / BEP20)
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={160}
                      value={cfgUsdt}
                      onChange={(e) => setCfgUsdt(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono-num text-sm text-left"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      بيانات التحويل البنكي (IBAN / رقم الحساب / البنك)
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={cfgBank}
                      onChange={(e) => setCfgBank(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      ملاحظات تظهر للمشترك عند الدفع
                    </label>
                    <textarea
                      rows={2}
                      maxLength={300}
                      value={cfgNotes}
                      onChange={(e) => setCfgNotes(e.target.value)}
                      className="w-full p-3 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingCfg}
                    className="h-10 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold"
                  >
                    {savingCfg ? 'جاري الحفظ...' : 'حفظ تعديلات الدفع والبنوك'}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
