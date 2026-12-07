import type { CountryInfo, VipNumberOption, VipTier } from '../types.ts';

export const COUNTRIES: CountryInfo[] = [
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

function buildVipPattern(
  prefix: string,
  totalLength: number,
  tier: Exclude<VipTier, 'custom'>
): string {
  const remaining = Math.max(4, totalLength - prefix.length);
  const a = randomDigit();
  const b = randomDigit(a);
  let tail = '';

  if (tier === 'royal') {
    if (remaining >= 7) {
      const midLen = remaining - 4;
      tail = String(a).repeat(midLen) + String(b).repeat(4);
    } else {
      tail = String(a).repeat(remaining - 3) + String(b).repeat(3);
    }
  } else if (tier === 'sequential') {
    const start = Math.floor(Math.random() * 4) + 1;
    for (let i = 0; i < remaining; i++) {
      tail += String((start + i) % 10);
    }
  } else {
    // mirror / rhythmic pattern like 707070 or 2003000
    const style = Math.random() > 0.5 ? 'alternating' : 'zeros';
    if (style === 'alternating') {
      for (let i = 0; i < remaining; i++) {
        tail += i % 2 === 0 ? String(a) : String(b);
      }
    } else {
      const head = String(randomDigit(0));
      const mid = String(randomDigit(0));
      if (remaining >= 7) {
        tail = head + '00' + mid + '0'.repeat(remaining - 4);
      } else {
        tail = head + '0'.repeat(remaining - 2) + mid;
      }
    }
  }

  return (prefix + tail).slice(0, totalLength);
}

const TIER_LABELS: Record<Exclude<VipTier, 'custom'>, string> = {
  royal: 'رقم ملكي',
  sequential: 'متسلسل',
  mirror: 'متناغم',
};

export function generateVipNumbersForCountry(
  country: CountryInfo,
  takenNormalized: Set<string>,
  count = 9
): VipNumberOption[] {
  const results: VipNumberOption[] = [];
  const seen = new Set<string>();
  const tiers: Exclude<VipTier, 'custom'>[] = ['royal', 'mirror', 'sequential'];

  let attempts = 0;
  while (results.length < count && attempts < 180) {
    attempts++;
    const tier = tiers[results.length % tiers.length];
    const prefix = randomFrom(country.mobilePrefixes);
    const subscriberDigits = buildVipPattern(prefix, country.subscriberLength, tier);
    const normalized = country.dialDigits + subscriberDigits;
    if (seen.has(normalized) || takenNormalized.has(normalized)) continue;

    seen.add(normalized);
    results.push({
      normalized,
      subscriberDigits,
      formatted: `${country.dialCode} ${formatSubscriberDigits(subscriberDigits, country.groups)}`,
      countryCode: country.code,
      dialCode: country.dialCode,
      tier,
      tierLabel: TIER_LABELS[tier],
    });
  }

  return results;
}
