import type { PaymentMethodsConfig } from '../types.ts';

export const DEFAULT_AWAY_TEXT =
  'عذراً، أنا غير موجود الآن أو مشغول الآن، يمكنكم الاتصال ما بين الساعة 10 صباحاً والساعة 8 مساءً.';

export const DEFAULT_PAYMENT_CONFIG: PaymentMethodsConfig = {
  goldenPriceUsd: 10,
  instapay: 'zadtoo@instapay',
  wallet: '+20 100 000 0000 (فودافون كاش / محفظة إلكترونية)',
  usdt: 'TRC20 — تواصل مع الإدارة لتأكيد عنوان المحفظة',
  bank: 'تحويل بنكي دولي — عبر بيانات الإدارة المعتمدة',
  notes: 'أدخل رقم المرجع أو اسم المحول بعد الدفع لتفعيل العضوية الذهبية خلال دقائق.',
};

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Enhances Opus SDP parameters for crisp, low-latency, packet-loss-resilient HD voice.
 */
export function boostOpusSdp(sdp: string): string {
  if (!sdp) return sdp;
  const opusRtpmap = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000/i);
  if (!opusRtpmap) return sdp;
  const pt = opusRtpmap[1];
  const fmtpRegex = new RegExp(`(a=fmtp:${pt}\\s+)([^\\r\\n]+)`, 'i');
  if (fmtpRegex.test(sdp)) {
    return sdp.replace(fmtpRegex, (_full, prefix: string, params: string) => {
      const cleanParams = params
        .replace(/maxaveragebitrate=\d+;?/gi, '')
        .replace(/useinbandfec=\d+;?/gi, '')
        .replace(/cbr=\d+;?/gi, '')
        .replace(/dtx=\d+;?/gi, '')
        .replace(/;+$/, '');
      const glue = cleanParams ? `${cleanParams};` : '';
      return `${prefix}${glue}minptime=10;useinbandfec=1;maxaveragebitrate=48000;cbr=0;dtx=0`;
    });
  }
  return sdp.replace(
    new RegExp(`(a=rtpmap:${pt}\\s+opus/48000[^\\r\\n]*)`, 'i'),
    `$1\r\na=fmtp:${pt} minptime=10;useinbandfec=1;maxaveragebitrate=48000;cbr=0;dtx=0`
  );
}

/**
 * Compresses static images or preserves animated GIFs within Firestore & WebSocket safe limits (<215KB).
 */
export async function compressChatImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('يرجى اختيار ملف صورة صالح (GIF أو JPG أو PNG أو WebP).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  // Preserve animated GIFs directly when compact enough
  if (file.type === 'image/gif') {
    if (rawDataUrl.length <= 215000) {
      return rawDataUrl;
    }
    throw new Error('حجم الصورة المتحركة (GIF) يتجاوز 160 كيلوبايت. اختر GIF أصغر للإرسال الفوري.');
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('تعذر فتح الصورة المختارة.'));
    image.src = rawDataUrl;
  });

  const maxSide = 720;
  const origW = img.naturalWidth || img.width || maxSide;
  const origH = img.naturalHeight || img.height || maxSide;
  const scale = Math.min(1, maxSide / Math.max(origW, origH));
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('المتصفح لا يدعم معالجة الصور.');
  }

  ctx.drawImage(img, 0, 0, targetW, targetH);

  let output = canvas.toDataURL('image/webp', 0.8);
  if (output.length > 205000 || !output.startsWith('data:image/webp')) {
    output = canvas.toDataURL('image/jpeg', 0.75);
  }
  if (output.length > 205000) {
    output = canvas.toDataURL('image/jpeg', 0.52);
  }
  if (output.length > 218000) {
    throw new Error('حجم الصورة كبير جداً بعد الضغط، اختر صورة أصغر.');
  }
  return output;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر تحويل التسجيل الصوتي.'));
    reader.readAsDataURL(blob);
  });
}

export function speakArabicAwayGreeting(text: string): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    return () => {};
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.trim());
    const voices = window.speechSynthesis.getVoices();
    const arVoice = voices.find((v) => v.lang.toLowerCase().startsWith('ar'));
    if (arVoice) {
      utterance.voice = arVoice;
      utterance.lang = arVoice.lang;
    } else {
      utterance.lang = 'ar-EG';
    }
    utterance.rate = 0.96;
    utterance.pitch = 1;
    window.speechSynthesis.speak(utterance);
    return () => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    };
  } catch {
    return () => {};
  }
}

export function playDataUrlAudio(dataUrl: string, onEnded?: () => void): () => void {
  if (typeof window === 'undefined' || !dataUrl) return () => {};
  const audio = new Audio(dataUrl);
  if (onEnded) {
    audio.addEventListener('ended', onEnded);
  }
  void audio.play().catch(() => {
    onEnded?.();
  });
  return () => {
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // ignore
    }
  };
}
