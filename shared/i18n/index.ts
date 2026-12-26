import en from './en.json' with { type: 'json' };
import ta from './ta.json' with { type: 'json' };

export type Lang = 'en' | 'ta';

const DICTS = { en, ta } as const;

export function t(lang: Lang, key: string): string {
  const parts = key.split('.');
  let cur: unknown = DICTS[lang] ?? DICTS.en;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      // Fallback to English
      let fb: unknown = DICTS.en;
      for (const p of parts) {
        if (fb && typeof fb === 'object' && p in (fb as Record<string, unknown>)) {
          fb = (fb as Record<string, unknown>)[p];
        } else {
          return key;
        }
      }
      return typeof fb === 'string' ? fb : key;
    }
  }
  return typeof cur === 'string' ? cur : key;
}

export { en, ta };
