import type { CountryInfo, GoldenAnalysis, VipNumberOption, VipTier } from '../types.ts';

export const GOLDEN_ANNUAL_PRICE_USD = 10;
export const TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
export const EXPIRED_GRACE_MS = 30 * 24 * 60 * 60 * 1000;
export const PENDING_HOLD_MS = 3 * 24 * 60 * 60 * 1000;

export const COUNTRIES: CountryInfo[] = [
  {
    code: 'PS',
    nameAr: 'فلسطين',
    nameEn: 'Palestine',
    dialCode: '+970',
    dialDigits: '970',
    flag: '🇵🇸',
    mobilePrefixes: ['599', '598', '559', '597', '566', '567', '568', '569'],
    subscriberLength: 9,
    groups: [3, 3, 3],
  },
  {
    code: 'SA',
    nameAr: 'السعودية',
    nameEn: 'Saudi Arabia',
    dialCode: '+966',
    dialDigits: '966',
    flag: '🇸🇦',
    mobilePrefixes: ['50', '53', '54', '55', '56', '58', '59'],
    subscriberLength: 9,
    groups: [2, 3, 4],
  },
  {
    code: 'AE',
    nameAr: 'الإمارات',
    nameEn: 'UAE',
    dialCode: '+971',
    dialDigits: '971',
    flag: '🇦🇪',
    mobilePrefixes: ['50', '52', '54', '55', '56', '58'],
    subscriberLength: 9,
    groups: [2, 3, 4],
  },
  {
    code: 'EG',
    nameAr: 'مصر',
    nameEn: 'Egypt',
    dialCode: '+20',
    dialDigits: '20',
    flag: '🇪🇬',
    mobilePrefixes: ['10', '11', '12', '15'],
    subscriberLength: 10,
    groups: [2, 4, 4],
  },
  {
    code: 'JO',
    nameAr: 'الأردن',
    nameEn: 'Jordan',
    dialCode: '+962',
    dialDigits: '962',
    flag: '🇯🇴',
    mobilePrefixes: ['77', '78', '79'],
    subscriberLength: 9,
    groups: [2, 3, 4],
  },
  {
    code: 'KW',
    nameAr: 'الكويت',
    nameEn: 'Kuwait',
    dialCode: '+965',
    dialDigits: '965',
    flag: '🇰🇼',
    mobilePrefixes: ['50', '55', '60', '66', '99'],
    subscriberLength: 8,
    groups: [4, 4],
  },
  {
    code: 'QA',
    nameAr: 'قطر',
    nameEn: 'Qatar',
    dialCode: '+974',
    dialDigits: '974',
    flag: '🇶🇦',
    mobilePrefixes: ['33', '55', '66', '77'],
    subscriberLength: 8,
    groups: [4, 4],
  },
  {
    code: 'BH',
    nameAr: 'البحرين',
    nameEn: 'Bahrain',
    dialCode: '+973',
    dialDigits: '973',
    flag: '🇧🇭',
    mobilePrefixes: ['32', '33', '36', '39'],
    subscriberLength: 8,
    groups: [4, 4],
  },
  {
    code: 'OM',
    nameAr: 'عُمان',
    nameEn: 'Oman',
    dialCode: '+968',
    dialDigits: '968',
    flag: '🇴🇲',
    mobilePrefixes: ['71', '79', '91', '92', '99'],
    subscriberLength: 8,
    groups: [4, 4],
  },
  {
    code: 'IQ',
    nameAr: 'العراق',
    nameEn: 'Iraq',
    dialCode: '+964',
    dialDigits: '964',
    flag: '🇮🇶',
    mobilePrefixes: ['750', '770', '780', '790'],
    subscriberLength: 10,
    groups: [3, 3, 4],
  },
  {
    code: 'LB',
    nameAr: 'لبنان',
    nameEn: 'Lebanon',
    dialCode: '+961',
    dialDigits: '961',
    flag: '🇱🇧',
    mobilePrefixes: ['70', '71', '76', '78', '81'],
    subscriberLength: 8,
    groups: [2, 3, 3],
  },
  {
    code: 'MA',
    nameAr: 'المغرب',
    nameEn: 'Morocco',
    dialCode: '+212',
    dialDigits: '212',
    flag: '🇲🇦',
    mobilePrefixes: ['61', '65', '66', '67', '70'],
    subscriberLength: 9,
    groups: [3, 3, 3],
  },
  {
    code: 'TN',
    nameAr: 'تونس',
    nameEn: 'Tunisia',
    dialCode: '+216',
    dialDigits: '216',
    flag: '🇹🇳',
    mobilePrefixes: ['20', '22', '50', '55', '98'],
    subscriberLength: 8,
    groups: [2, 3, 3],
  },
  {
    code: 'TR',
    nameAr: 'تركيا',
    nameEn: 'Turkey',
    dialCode: '+90',
    dialDigits: '90',
    flag: '🇹🇷',
    mobilePrefixes: ['532', '533', '542', '555'],
    subscriberLength: 10,
    groups: [3, 3, 4],
  },
  {
    code: 'GB',
    nameAr: 'بريطانيا',
    nameEn: 'United Kingdom',
    dialCode: '+44',
    dialDigits: '44',
    flag: '🇬🇧',
    mobilePrefixes: ['7700', '7911', '7400'],
    subscriberLength: 10,
    groups: [4, 6],
  },
  {
    code: 'US',
    nameAr: 'أمريكا',
    nameEn: 'United States',
    dialCode: '+1',
    dialDigits: '1',
    flag: '🇺🇸',
    mobilePrefixes: ['212', '310', '415', '646', '305'],
    subscriberLength: 10,
    groups: [3, 3, 4],
  },
  {
    code: 'DE',
    nameAr: 'ألمانيا',
    nameEn: 'Germany',
    dialCode: '+49',
    dialDigits: '49',
    flag: '🇩🇪',
    mobilePrefixes: ['151', '160', '170', '176'],
    subscriberLength: 11,
    groups: [3, 4, 4],
  },
  {
    code: 'FR',
    nameAr: 'فرنسا',
    nameEn: 'France',
    dialCode: '+33',
    dialDigits: '33',
    flag: '🇫🇷',
    mobilePrefixes: ['61', '65', '68', '77'],
    subscriberLength: 9,
    groups: [1, 2, 2, 2, 2],
  },
];

export const ECHO_TEST_NUMBER = '0001000000';
export const ECHO_TEST_FORMATTED = '+000 100 0000';

export function getCountryByCode(code: string): CountryInfo | undefined {
  return COUNTRIES.find((c) => c.code === code.toUpperCase());
}

export function normalizePhoneDigits(input: string): string {
  return input.replace(/[^\d]/g, '');
}

/**
 * Strips optional local leading '0' inside subscriber digits when appended after dialCode
 * (e.g. "0599151222" -> "599151222" for +970599151222).
 */
export function normalizeSubscriberForCountry(rawDigits: string): string {
  const clean = normalizePhoneDigits(rawDigits);
  return clean.startsWith('0') && clean.length > 1 ? clean.replace(/^0+/, '') : clean;
}

export function detectCountryFromDigits(digits: string): CountryInfo | undefined {
  const clean = normalizePhoneDigits(digits);
  if (!clean) return undefined;
  const sorted = [...COUNTRIES].sort((a, b) => b.dialDigits.length - a.dialDigits.length);
  return sorted.find((c) => clean.startsWith(c.dialDigits));
}

export function formatSubscriberDigits(subscriber: string, groups: number[]): string {
  const parts: string[] = [];
  let cursor = 0;
  for (const size of groups) {
    if (cursor >= subscriber.length) break;
    parts.push(subscriber.slice(cursor, cursor + size));
    cursor += size;
  }
  if (cursor < subscriber.length) {
    parts.push(subscriber.slice(cursor));
  }
  return parts.join(' ');
}

export function formatInternationalNumber(digits: string): string {
  const clean = normalizePhoneDigits(digits);
  if (!clean) return '';
  if (clean === ECHO_TEST_NUMBER) return ECHO_TEST_FORMATTED;
  const country = detectCountryFromDigits(clean);
  if (!country) {
    return '+' + clean.replace(/(\d{3})(?=\d)/g, '$1 ').trim();
  }
  const rest = clean.slice(country.dialDigits.length);
  if (!rest) return country.dialCode;
  return `${country.dialCode} ${formatSubscriberDigits(rest, country.groups)}`;
}

/**
 * Detects whether a subscriber number (or full international number) qualifies as a
 * Royal / Golden VIP number (عضوية ذهبية ملكية - $10/سنة).
 */
export function analyzeRoyalGoldenNumber(
  digitsOrFull: string,
  knownDialDigits?: string
): GoldenAnalysis {
  const clean = normalizePhoneDigits(digitsOrFull);
  let target = clean;

  if (knownDialDigits && clean.startsWith(knownDialDigits)) {
    target = clean.slice(knownDialDigits.length);
  } else {
    const detected = detectCountryFromDigits(clean);
    if (detected && clean.length > detected.dialDigits.length + 4) {
      target = clean.slice(detected.dialDigits.length);
    }
  }

  if (target.length < 4) {
    return { isGolden: false, reasonLabel: 'رقم عادي', priceUsd: 0 };
  }

  // 1. Five, four, or three consecutive identical digits (e.g. 55555, 7777, 999)
  const repeatMatch = target.match(/(\d)\1{2,}/);
  if (repeatMatch) {
    const len = repeatMatch[0].length;
    if (len >= 5) {
      return { isGolden: true, reasonLabel: 'رقم ملكي خماسي مكرر', priceUsd: GOLDEN_ANNUAL_PRICE_USD };
    }
    if (len === 4) {
      return { isGolden: true, reasonLabel: 'رقم ملكي رباعي مكرر', priceUsd: GOLDEN_ANNUAL_PRICE_USD };
    }
    return { isGolden: true, reasonLabel: 'رقم ملكي ثلاثي مكرر', priceUsd: GOLDEN_ANNUAL_PRICE_USD };
  }

  // 2. Sequential pairs: AABBCC (e.g. 112233, 559922) or AABB with distinct digits
  const triplePairMatch = target.match(/(\d)\1(\d)\2(\d)\3/);
  if (triplePairMatch && triplePairMatch[1] !== triplePairMatch[2]) {
    return {
      isGolden: true,
      reasonLabel: 'رقم ملكي ثلاثي الأزواج المكررة',
      priceUsd: GOLDEN_ANNUAL_PRICE_USD,
    };
  }

  const doublePairMatch = target.match(/(\d)\1(\d)\2/);
  if (doublePairMatch && doublePairMatch[1] !== doublePairMatch[2]) {
    return {
      isGolden: true,
      reasonLabel: 'رقم ملكي مكرر ثنائي',
      priceUsd: GOLDEN_ANNUAL_PRICE_USD,
    };
  }

  // 3. Alternating rhythm: ABAB / 10101010 / 20202 / 212121 / 5151
  const altMatch = target.match(/(\d)(\d)\1\2/);
  if (altMatch && altMatch[1] !== altMatch[2]) {
    return {
      isGolden: true,
      reasonLabel: 'رقم ملكي متناغم',
      priceUsd: GOLDEN_ANNUAL_PRICE_USD,
    };
  }

  // 4. Repeated 3-digit block: ABCABC (e.g. 123123, 509509)
  if (/(\d{3})\1/.test(target)) {
    return {
      isGolden: true,
      reasonLabel: 'رقم ملكي متطابق',
      priceUsd: GOLDEN_ANNUAL_PRICE_USD,
    };
  }

  // 5. Ascending or descending 5+ sequential run (e.g. 12345, 98765)
  for (let i = 0; i <= target.length - 5; i++) {
    const slice = target.slice(i, i + 5);
    let asc = true;
    let desc = true;
    for (let j = 1; j < slice.length; j++) {
      const diff = Number(slice[j]) - Number(slice[j - 1]);
      if (diff !== 1) asc = false;
      if (diff !== -1) desc = false;
    }
    if (asc || desc) {
      return {
        isGolden: true,
        reasonLabel: 'رقم ملكي متسلسل',
        priceUsd: GOLDEN_ANNUAL_PRICE_USD,
      };
    }
  }

  return { isGolden: false, reasonLabel: 'رقم قياسي مجاني', priceUsd: 0 };
}

function randomFrom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomDigit(exclude?: number): number {
  let d = Math.floor(Math.random() * 10);
  if (exclude !== undefined && d === exclude) {
    d = (d + 1 + Math.floor(Math.random() * 8)) % 10;
  }
  return d;
}

function buildPatternTail(
  prefix: string,
  totalLength: number,
  mode: 'royal_repeat' | 'royal_pairs' | 'royal_rhythm' | 'royal_seq' | 'standard'
): string {
  const remaining = Math.max(4, totalLength - prefix.length);
  const a = randomDigit();
  const b = randomDigit(a);
  const c = randomDigit(b);
  let tail = '';

  if (mode === 'royal_repeat') {
    if (remaining >= 6) {
      tail = String(a).repeat(remaining - 4) + String(b).repeat(4);
    } else {
      tail = String(a) + String(b).repeat(remaining - 1);
    }
  } else if (mode === 'royal_pairs') {
    if (remaining >= 6) {
      tail = String(a).repeat(2) + String(b).repeat(2) + String(c).repeat(remaining - 4);
    } else {
      tail = String(a).repeat(2) + String(b).repeat(remaining - 2);
    }
  } else if (mode === 'royal_rhythm') {
    for (let i = 0; i < remaining; i++) {
      tail += i % 2 === 0 ? String(a) : String(b);
    }
  } else if (mode === 'royal_seq') {
    const start = Math.floor(Math.random() * 4) + 1;
    for (let i = 0; i < remaining; i++) {
      tail += String((start + i) % 10);
    }
  } else {
    // Non-golden everyday standard free number
    for (let i = 0; i < remaining; i++) {
      const prev = i > 0 ? Number(tail[i - 1]) : undefined;
      tail += String(randomDigit(prev));
    }
  }

  return (prefix + tail).slice(0, totalLength);
}

export function generateVipNumbersForCountry(
  country: CountryInfo,
  takenNormalized: Set<string>,
  count = 9
): VipNumberOption[] {
  const results: VipNumberOption[] = [];
  const seen = new Set<string>();
  const modes: Array<'royal_repeat' | 'royal_pairs' | 'royal_rhythm' | 'standard' | 'royal_seq'> = [
    'royal_repeat',
    'royal_pairs',
    'standard',
    'royal_rhythm',
    'standard',
    'royal_seq',
    'standard',
    'royal_repeat',
    'royal_rhythm',
  ];

  let attempts = 0;
  while (results.length < count && attempts < 240) {
    attempts++;
    const mode = modes[results.length % modes.length];
    const prefix = randomFrom(country.mobilePrefixes);
    const subscriberDigits = buildPatternTail(prefix, country.subscriberLength, mode);
    const normalized = country.dialDigits + subscriberDigits;
    if (seen.has(normalized) || takenNormalized.has(normalized)) continue;

    const analysis = analyzeRoyalGoldenNumber(subscriberDigits);
    if (mode === 'standard' && analysis.isGolden) continue;

    seen.add(normalized);
    const tier: VipTier = !analysis.isGolden
      ? 'custom'
      : mode === 'royal_seq'
        ? 'sequential'
        : mode === 'royal_rhythm'
          ? 'mirror'
          : 'royal';

    results.push({
      normalized,
      subscriberDigits,
      formatted: `${country.dialCode} ${formatSubscriberDigits(subscriberDigits, country.groups)}`,
      countryCode: country.code,
      dialCode: country.dialCode,
      tier,
      tierLabel: analysis.isGolden ? analysis.reasonLabel : 'رقم متاح',
      isGolden: analysis.isGolden,
      goldenReason: analysis.isGolden ? analysis.reasonLabel : undefined,
      priceUsd: analysis.priceUsd,
    });
  }

  return results;
}

export function generateSplitNumbersForCountry(
  country: CountryInfo,
  takenNormalized: Set<string>,
  countPerPool = 9
): { standardNumbers: VipNumberOption[]; royalNumbers: VipNumberOption[] } {
  const standardNumbers: VipNumberOption[] = [];
  const royalNumbers: VipNumberOption[] = [];
  const seen = new Set<string>(takenNormalized);

  let stdAttempts = 0;
  while (standardNumbers.length < countPerPool && stdAttempts < 300) {
    stdAttempts++;
    const prefix = randomFrom(country.mobilePrefixes);
    const subscriberDigits = buildPatternTail(prefix, country.subscriberLength, 'standard');
    const normalized = country.dialDigits + subscriberDigits;
    if (seen.has(normalized)) continue;
    const analysis = analyzeRoyalGoldenNumber(subscriberDigits);
    if (analysis.isGolden) continue;
    seen.add(normalized);
    standardNumbers.push({
      normalized,
      subscriberDigits,
      formatted: `${country.dialCode} ${formatSubscriberDigits(subscriberDigits, country.groups)}`,
      countryCode: country.code,
      dialCode: country.dialCode,
      tier: 'custom',
      tierLabel: 'رقم قياسي',
      isGolden: false,
      priceUsd: 0,
    });
  }

  const royalModes: Array<'royal_repeat' | 'royal_pairs' | 'royal_rhythm' | 'royal_seq'> = [
    'royal_repeat',
    'royal_pairs',
    'royal_rhythm',
    'royal_seq',
  ];
  let royalAttempts = 0;
  while (royalNumbers.length < countPerPool && royalAttempts < 300) {
    royalAttempts++;
    const mode = royalModes[royalNumbers.length % royalModes.length];
    const prefix = randomFrom(country.mobilePrefixes);
    const subscriberDigits = buildPatternTail(prefix, country.subscriberLength, mode);
    const normalized = country.dialDigits + subscriberDigits;
    if (seen.has(normalized)) continue;
    const analysis = analyzeRoyalGoldenNumber(subscriberDigits);
    if (!analysis.isGolden) continue;
    seen.add(normalized);
    const tier: VipTier =
      mode === 'royal_seq' ? 'sequential' : mode === 'royal_rhythm' ? 'mirror' : 'royal';
    royalNumbers.push({
      normalized,
      subscriberDigits,
      formatted: `${country.dialCode} ${formatSubscriberDigits(subscriberDigits, country.groups)}`,
      countryCode: country.code,
      dialCode: country.dialCode,
      tier,
      tierLabel: analysis.reasonLabel,
      isGolden: true,
      goldenReason: analysis.reasonLabel,
      priceUsd: GOLDEN_ANNUAL_PRICE_USD,
    });
  }

  return { standardNumbers, royalNumbers };
}
