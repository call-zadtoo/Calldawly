export const PUBLIC_APP_ORIGIN = 'https://untitled-9586.ai.studio';

export function buildPublicCallLink(normalized: string): string {
  const clean = normalized.replace(/\D/g, '');
  return `${PUBLIC_APP_ORIGIN}/?call=${encodeURIComponent(clean)}`;
}

export async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('يرجى اختيار ملف صورة صالح (JPG أو PNG أو WebP).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('تعذر معالجة الصورة المختارة.'));
    image.src = dataUrl;
  });

  const size = 160;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('المتصفح لا يدعم معالجة الصور.');
  }

  const minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const sx = Math.max(0, Math.floor(((img.naturalWidth || img.width) - minSide) / 2));
  const sy = Math.max(0, Math.floor(((img.naturalHeight || img.height) - minSide) / 2));

  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

  let output = canvas.toDataURL('image/jpeg', 0.78);
  if (output.length > 52000) {
    output = canvas.toDataURL('image/jpeg', 0.55);
  }
  if (output.length > 58000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(output)) {
    throw new Error('حجم الصورة كبير جداً بعد الضغط، اختر صورة أصغر.');
  }
  return output;
}
