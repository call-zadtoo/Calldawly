import { Mic, Pause, Play, Send, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { blobToDataUrl, formatDurationClock } from '../utils/mediaHelpers.ts';

interface VoiceRecorderControlProps {
  compact?: boolean;
  dark?: boolean;
  initialAudioUrl?: string;
  sendLabel?: string;
  onAudioReady?: (dataUrl: string, durationSec: number) => void;
  onSend?: (dataUrl: string, durationSec: number) => Promise<void> | void;
  onClear?: () => void;
}

export function VoiceRecorderControl({
  compact = false,
  dark = true,
  initialAudioUrl,
  sendLabel = 'إرسال الصوت',
  onAudioReady,
  onSend,
  onClear,
}: VoiceRecorderControlProps) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(initialAudioUrl || null);
  const [playing, setPlaying] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const secondsRef = useRef(0);

  useEffect(() => {
    setAudioDataUrl(initialAudioUrl || null);
  }, [initialAudioUrl]);

  useEffect(() => {
    secondsRef.current = seconds;
  }, [seconds]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
    };
  }, []);

  const stopTracks = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('المتصفح لا يدعم تسجيل الصوت.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const mimeTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime = mimeTypes.find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime, audioBitsPerSecond: 24000 })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stopTracks();
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size < 300) {
          setError('التسجيل قصير جداً، حاول مجدداً.');
          return;
        }
        try {
          const dataUrl = await blobToDataUrl(blob);
          if (dataUrl.length > 215000) {
            setError('التسجيل طويل جداً، يُرجى اختصار الرسالة الصوتية إلى أقل من 40 ثانية.');
            return;
          }
          setAudioDataUrl(dataUrl);
          onAudioReady?.(dataUrl, Math.max(1, secondsRef.current));
        } catch {
          setError('تعذر معالجة التسجيل الصوتي.');
        }
      };

      recorderRef.current = recorder;
      setSeconds(0);
      secondsRef.current = 0;
      setRecording(true);
      recorder.start(250);

      timerRef.current = window.setInterval(() => {
        setSeconds((prev) => {
          const next = prev + 1;
          if (next >= 40) {
            stopRecording();
          }
          return next;
        });
      }, 1000);
    } catch {
      setError('يرجى السماح باستخدام الميكروفون لتسجيل الصوت.');
    }
  };

  const togglePlayPreview = () => {
    if (!audioDataUrl) return;
    if (playing && previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
      setPlaying(false);
      return;
    }
    const audio = new Audio(audioDataUrl);
    previewAudioRef.current = audio;
    audio.onended = () => setPlaying(false);
    setPlaying(true);
    void audio.play().catch(() => setPlaying(false));
  };

  const handleDelete = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    setPlaying(false);
    setAudioDataUrl(null);
    setSeconds(0);
    setError(null);
    onClear?.();
  };

  const handleSend = async () => {
    if (!audioDataUrl || !onSend) return;
    setSending(true);
    try {
      await onSend(audioDataUrl, Math.max(1, seconds));
      handleDelete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال التسجيل.');
    } finally {
      setSending(false);
    }
  };

  const surfaceCls = dark
    ? 'bg-slate-900 border-slate-700 text-white'
    : 'bg-slate-50 border-slate-200 text-slate-900';

  return (
    <div className={`rounded-xl border p-2.5 space-y-2 ${surfaceCls}`}>
      {!audioDataUrl ? (
        <div className="flex items-center justify-between gap-2">
          {!recording ? (
            <button
              type="button"
              onClick={() => void startRecording()}
              className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>{compact ? 'تسجيل صوت' : 'اضغط لتسجيل رسالة صوتية'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>إيقاف التسجيل</span>
            </button>
          )}

          <div className="flex items-center gap-2 text-xs font-mono-num">
            {recording && <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />}
            <span dir="ltr">{formatDurationClock(seconds)} / 00:40</span>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlayPreview}
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                dark
                  ? 'bg-slate-800 hover:bg-slate-700 text-emerald-300'
                  : 'bg-white border border-slate-300 hover:bg-slate-100 text-slate-800'
              }`}
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{playing ? 'إيقاف' : 'سماع'}</span>
            </button>

            <button
              type="button"
              onClick={handleDelete}
              className="h-8 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-semibold inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف</span>
            </button>
          </div>

          {onSend && (
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSend()}
              className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? 'جاري الإرسال...' : sendLabel}</span>
            </button>
          )}
        </div>
      )}

      {error && <p className="text-[11px] text-rose-400 font-medium">{error}</p>}
    </div>
  );
}
