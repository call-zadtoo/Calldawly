import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ECHO_TEST_FORMATTED,
  ECHO_TEST_NUMBER,
  detectCountryFromDigits,
  formatInternationalNumber,
  normalizePhoneDigits,
} from '../data/countries.ts';
import type {
  ActiveCallInfo,
  CallHistoryEntry,
  CallPhase,
  DirectoryEntry,
  UserLineAccount,
} from '../types.ts';
import { soundEngine } from '../utils/soundEngine.ts';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export type WsConnectionStatus = 'disconnected' | 'connecting' | 'connected';

interface IncomingOfferPayload {
  callId: string;
  from: string;
  fromFormatted: string;
  fromName: string;
  fromCountryCode: string;
  sdp: RTCSessionDescriptionInit;
}

export function useWebRtcPhone(isGuestTab: boolean) {
  const [account, setAccount] = useState<UserLineAccount | null>(null);
  const [wsTicket, setWsTicket] = useState<string | null>(null);
  const [loadingAccount, setLoadingAccount] = useState(true);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('disconnected');
  const [directory, setDirectory] = useState<DirectoryEntry[]>([]);
  const [callPhase, setCallPhase] = useState<CallPhase>('idle');
  const [activeCall, setActiveCall] = useState<ActiveCallInfo | null>(null);
  const [callSeconds, setCallSeconds] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [history, setHistory] = useState<CallHistoryEntry[]>([]);
  const [dialInput, setDialInput] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    const callParam = params.get('call');
    return callParam ? normalizePhoneDigits(callParam) : '';
  });

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const incomingOfferRef = useRef<IncomingOfferPayload | null>(null);
  const echoAudioCtxRef = useRef<AudioContext | null>(null);
  const analyserIntervalRef = useRef<number | null>(null);
  const callPhaseRef = useRef<CallPhase>('idle');
  const activeCallRef = useRef<ActiveCallInfo | null>(null);
  const callSecondsRef = useRef<number>(0);
  const wsTicketRef = useRef<string | null>(null);

  useEffect(() => {
    callPhaseRef.current = callPhase;
  }, [callPhase]);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    callSecondsRef.current = callSeconds;
  }, [callSeconds]);

  useEffect(() => {
    wsTicketRef.current = wsTicket;
  }, [wsTicket]);

  const recordHistory = useCallback(
    (
      call: ActiveCallInfo,
      status: CallHistoryEntry['status'],
      durationSeconds: number
    ) => {
      setHistory((prev) => [
        {
          id: `${call.callId}-${Date.now()}`,
          direction: call.direction,
          peerNormalized: call.peerNormalized,
          peerFormatted: call.peerFormatted,
          peerName: call.peerName,
          peerCountryCode: call.peerCountryCode,
          status,
          durationSeconds,
          timestamp: Date.now(),
        },
        ...prev.slice(0, 24),
      ]);
    },
    []
  );

  const stopMediaAndPc = useCallback(() => {
    soundEngine.stopAllRings();

    if (analyserIntervalRef.current !== null) {
      window.clearInterval(analyserIntervalRef.current);
      analyserIntervalRef.current = null;
    }
    setAudioLevel(0);

    if (echoAudioCtxRef.current) {
      void echoAudioCtxRef.current.close().catch(() => {});
      echoAudioCtxRef.current = null;
    }

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }

    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }

    pendingIceRef.current = [];
    incomingOfferRef.current = null;
    setIsMuted(false);
  }, []);

  const startMicAnalyser = useCallback((stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      analyserIntervalRef.current = window.setInterval(() => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setAudioLevel(Math.min(100, Math.round((avg / 128) * 100)));
      }, 90);

      // Keep reference to close with echo ctx if unused, or clean up via separate ref
      const origStop = stream.getTracks()[0];
      if (origStop) {
        origStop.addEventListener('ended', () => {
          void ctx.close().catch(() => {});
        });
      }
    } catch {
      // ignore audio meter errors
    }
  }, []);

  const finishCallUi = useCallback(
    (reasonText: string, status: CallHistoryEntry['status']) => {
      const current = activeCallRef.current;
      const secs = callSecondsRef.current;
      stopMediaAndPc();
      soundEngine.playHangupTone();

      if (current) {
        recordHistory(current, status, secs);
        setActiveCall({ ...current, endReason: reasonText });
      }
      setCallPhase('ended');
      window.setTimeout(() => {
        if (callPhaseRef.current === 'ended') {
          setCallPhase('idle');
          setActiveCall(null);
          setCallSeconds(0);
        }
      }, 2200);
    },
    [recordHistory, stopMediaAndPc]
  );

  // Load saved account on mount
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      setLoadingAccount(true);
      try {
        const res = await fetch(
          `/api/numbers/me${isGuestTab ? '?skipCookie=1' : ''}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          account: UserLineAccount | null;
          wsTicket: string | null;
        };
        if (!cancelled) {
          setAccount(data.account);
          setWsTicket(data.wsTicket);
        }
      } catch {
        // ignore network bootstrap failure
      } finally {
        if (!cancelled) setLoadingAccount(false);
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [isGuestTab]);

  // Call duration timer
  useEffect(() => {
    if (callPhase !== 'connected') {
      setCallSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [callPhase]);

  // Speaker volume sync
  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.volume = isSpeakerOn ? 1 : 0.35;
    }
  }, [isSpeakerOn]);

  // Connect WebSocket signaling whenever wsTicket changes
  useEffect(() => {
    if (!wsTicket) {
      setWsStatus('disconnected');
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let closedIntentionally = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      if (closedIntentionally) return;
      setWsStatus('connecting');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws?ticket=${encodeURIComponent(wsTicket)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsStatus('connected');
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'connected' || type === 'directory:update') {
          if (Array.isArray(msg.directory)) {
            setDirectory(msg.directory as DirectoryEntry[]);
          }
          return;
        }

        if (type === 'call:incoming') {
          const callId = String(msg.callId || '');
          const from = String(msg.from || '');
          const fromFormatted = String(msg.fromFormatted || formatInternationalNumber(from));
          const fromName = String(msg.fromName || 'متصل دولي');
          const fromCountryCode = String(msg.fromCountryCode || '');
          const sdp = msg.sdp as RTCSessionDescriptionInit;

          if (callPhaseRef.current !== 'idle' && callPhaseRef.current !== 'ended') {
            ws.send(
              JSON.stringify({
                type: 'call:reject',
                to: from,
                callId,
                reason: 'busy',
              })
            );
            return;
          }

          incomingOfferRef.current = {
            callId,
            from,
            fromFormatted,
            fromName,
            fromCountryCode,
            sdp,
          };
          pendingIceRef.current = [];
          setActiveCall({
            callId,
            direction: 'incoming',
            peerNormalized: from,
            peerFormatted: fromFormatted,
            peerName: fromName,
            peerCountryCode: fromCountryCode,
          });
          setCallPhase('incoming');
          soundEngine.startIncomingRing();
          return;
        }

        if (type === 'call:answered') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId || !pcRef.current) return;
          soundEngine.stopAllRings();
          soundEngine.playConnectChime();
          const sdp = msg.sdp as RTCSessionDescriptionInit;
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(sdp));
          for (const candidate of pendingIceRef.current) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          }
          pendingIceRef.current = [];
          setCallPhase('connected');
          setActiveCall((prev) => (prev ? { ...prev, startedAt: Date.now() } : prev));
          return;
        }

        if (type === 'call:ice') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId) return;
          const candidate = msg.candidate as RTCIceCandidateInit | undefined;
          if (!candidate) return;
          if (pcRef.current && pcRef.current.remoteDescription) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } else {
            pendingIceRef.current.push(candidate);
          }
          return;
        }

        if (type === 'call:rejected') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId) return;
          const reason = msg.reason === 'busy' ? 'الخط مشغول' : 'تم رفض المكالمة';
          finishCallUi(reason, 'declined');
          return;
        }

        if (type === 'call:ended') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId) return;
          const wasConnected = callPhaseRef.current === 'connected';
          finishCallUi(
            wasConnected ? 'انتهت المكالمة' : 'مكالمة فائتة',
            wasConnected ? 'answered' : 'missed'
          );
          return;
        }

        if (type === 'call:error') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId) return;
          const message = String(msg.message || 'تعذر إتمام المكالمة');
          setErrorBanner(message);
          finishCallUi(message, 'unavailable');
          return;
        }

        if (type === 'call:dtmf') {
          const digit = String(msg.digit || '');
          if (digit) soundEngine.playDtmf(digit);
        }
      };

      ws.onclose = (ev) => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        setWsStatus('disconnected');
        if (!closedIntentionally && ev.code !== 4001 && ev.code !== 4002 && ev.code !== 4003) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      closedIntentionally = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [finishCallUi, wsTicket]);

  const setAuthenticatedLine = useCallback(
    (newAccount: UserLineAccount, newTicket: string) => {
      setAccount(newAccount);
      setWsTicket(newTicket);
      setErrorBanner(null);
    },
    []
  );

  const releaseLine = useCallback(async () => {
    stopMediaAndPc();
    setCallPhase('idle');
    setActiveCall(null);
    try {
      await fetch('/api/numbers/me', {
        method: 'DELETE',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(wsTicketRef.current ? { 'X-Line-Ticket': wsTicketRef.current } : {}),
        },
      });
    } catch {
      // ignore
    }
    setAccount(null);
    setWsTicket(null);
  }, [stopMediaAndPc]);

  const createPeerConnection = useCallback(
    (peerNormalized: string, callId: string) => {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pc.onicecandidate = (ev) => {
        if (ev.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'call:ice',
              to: peerNormalized,
              callId,
              candidate: ev.candidate.toJSON(),
            })
          );
        }
      };
      pc.ontrack = (ev) => {
        const [stream] = ev.streams;
        if (remoteAudioRef.current && stream) {
          remoteAudioRef.current.srcObject = stream;
          void remoteAudioRef.current.play().catch(() => {});
        }
      };
      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === 'failed' ||
          pc.connectionState === 'disconnected'
        ) {
          if (callPhaseRef.current === 'connected') {
            finishCallUi('انقطع الاتصال بالشبكة', 'answered');
          }
        }
      };
      pcRef.current = pc;
      return pc;
    },
    [finishCallUi]
  );

  const requestMicrophone = useCallback(async (): Promise<MediaStream | null> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorBanner('المتصفح الحالي لا يدعم الوصول للميكروفون.');
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localStreamRef.current = stream;
      startMicAnalyser(stream);
      return stream;
    } catch {
      setErrorBanner('يرجى السماح بالوصول للميكروفون من إعدادات المتصفح لإجراء المكالمة.');
      return null;
    }
  }, [startMicAnalyser]);

  const startEchoTestCall = useCallback(async () => {
    setErrorBanner(null);
    const stream = await requestMicrophone();
    if (!stream) return;

    const callId = `echo-${Date.now()}`;
    setActiveCall({
      callId,
      direction: 'outgoing',
      peerNormalized: ECHO_TEST_NUMBER,
      peerFormatted: ECHO_TEST_FORMATTED,
      peerName: 'مركز اختبار الصوت الدولي',
      peerCountryCode: 'ECHO',
      isEchoTest: true,
    });
    setCallPhase('ringing_out');
    soundEngine.startRingback();

    window.setTimeout(() => {
      if (activeCallRef.current?.callId !== callId) return;
      soundEngine.stopAllRings();
      soundEngine.playConnectChime();
      setCallPhase('connected');

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        echoAudioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const delay = ctx.createDelay(1.0);
        delay.delayTime.value = 0.45;
        const gain = ctx.createGain();
        gain.gain.value = 0.72;
        source.connect(delay);
        delay.connect(gain);
        gain.connect(ctx.destination);
      } catch {
        // ignore echo playback error
      }
    }, 1100);
  }, [requestMicrophone]);

  const startOutgoingCall = useCallback(
    async (rawTarget: string) => {
      setErrorBanner(null);
      const clean = normalizePhoneDigits(rawTarget);
      if (!clean) {
        setErrorBanner('أدخل رقم الهاتف الدولي أولاً.');
        return;
      }
      if (clean === ECHO_TEST_NUMBER) {
        await startEchoTestCall();
        return;
      }
      if (!account || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        setErrorBanner('اختر رقمك الدائم وتأكد من اتصالك بالشبكة أولاً.');
        return;
      }
      if (clean === account.normalized) {
        setErrorBanner('لا يمكنك الاتصال برقمك نفسه. افتح نافذة ثانية للتجربة برقم آخر.');
        return;
      }

      const stream = await requestMicrophone();
      if (!stream) return;

      const callId = `call-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const detected = detectCountryFromDigits(clean);
      const formatted = formatInternationalNumber(clean);
      const dirMatch = directory.find((d) => d.normalized === clean);

      pendingIceRef.current = [];
      setActiveCall({
        callId,
        direction: 'outgoing',
        peerNormalized: clean,
        peerFormatted: formatted,
        peerName: dirMatch?.displayName || detected?.nameAr || 'خط دولي',
        peerCountryCode: detected?.code || '',
      });
      setCallPhase('ringing_out');
      soundEngine.startRingback();

      const pc = createPeerConnection(clean, callId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      wsRef.current.send(
        JSON.stringify({
          type: 'call:offer',
          to: clean,
          callId,
          sdp: offer,
        })
      );
    },
    [account, createPeerConnection, directory, requestMicrophone, startEchoTestCall]
  );

  const acceptIncomingCall = useCallback(async () => {
    const offerPayload = incomingOfferRef.current;
    if (!offerPayload || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }

    soundEngine.stopAllRings();
    const stream = await requestMicrophone();
    if (!stream) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:reject',
          to: offerPayload.from,
          callId: offerPayload.callId,
          reason: 'declined',
        })
      );
      stopMediaAndPc();
      setCallPhase('idle');
      setActiveCall(null);
      return;
    }

    const pc = createPeerConnection(offerPayload.from, offerPayload.callId);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    await pc.setRemoteDescription(new RTCSessionDescription(offerPayload.sdp));
    for (const candidate of pendingIceRef.current) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    }
    pendingIceRef.current = [];

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    wsRef.current.send(
      JSON.stringify({
        type: 'call:answer',
        to: offerPayload.from,
        callId: offerPayload.callId,
        sdp: answer,
      })
    );

    soundEngine.playConnectChime();
    setCallPhase('connected');
    setActiveCall((prev) => (prev ? { ...prev, startedAt: Date.now() } : prev));
  }, [createPeerConnection, requestMicrophone, stopMediaAndPc]);

  const rejectIncomingCall = useCallback(() => {
    const offerPayload = incomingOfferRef.current;
    if (offerPayload && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:reject',
          to: offerPayload.from,
          callId: offerPayload.callId,
          reason: 'declined',
        })
      );
    }
    finishCallUi('تم رفض المكالمة', 'declined');
  }, [finishCallUi]);

  const hangupCall = useCallback(() => {
    const current = activeCallRef.current;
    if (
      current &&
      !current.isEchoTest &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:hangup',
          to: current.peerNormalized,
          callId: current.callId,
        })
      );
    }
    const wasConnected = callPhaseRef.current === 'connected';
    finishCallUi(
      wasConnected ? 'تم إنهاء المكالمة' : 'تم إلغاء الاتصال',
      wasConnected ? 'answered' : 'missed'
    );
  }, [finishCallUi]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !next;
        });
      }
      return next;
    });
  }, []);

  const toggleSpeaker = useCallback(() => {
    setIsSpeakerOn((prev) => !prev);
  }, []);

  const sendInCallDtmf = useCallback((digit: string) => {
    soundEngine.playDtmf(digit);
    const current = activeCallRef.current;
    if (
      current &&
      !current.isEchoTest &&
      callPhaseRef.current === 'connected' &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:dtmf',
          to: current.peerNormalized,
          callId: current.callId,
          digit,
        })
      );
    }
  }, []);

  return {
    account,
    wsTicket,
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
  };
}
