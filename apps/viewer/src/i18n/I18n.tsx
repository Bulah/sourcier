import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { LOCALES, detectLocale, translate, translatePlural } from "./strings.ts";
import type { Locale, PluralKey, StringKey, Vars } from "./strings.ts";

interface I18n {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: StringKey, vars?: Vars) => string;
  tn: (stem: PluralKey, count: number) => string;
  formatNumber: (value: number) => string;
  formatDateTime: (iso: string) => string;
}

const I18nContext = createContext<I18n | null>(null);
const STORAGE_KEY = "sourcier.locale";

function initialLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const known = LOCALES.find((locale) => locale === stored);
    if (known) return known;
  } catch {
    // Storage can be unavailable (private mode, file://): fall back to the browser language.
  }
  return detectLocale(navigator.languages);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Not persisted; the choice still holds for this session.
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<I18n>(() => {
    const number = new Intl.NumberFormat(locale);
    // Runs record UTC timestamps; showing them in UTC keeps a run reading the same everywhere.
    const dateTime = new Intl.DateTimeFormat(locale, {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "UTC",
    });
    return {
      locale,
      setLocale,
      t: (key, vars) => translate(locale, key, vars),
      tn: (stem, count) => translatePlural(locale, stem, count),
      formatNumber: (value) => number.format(value),
      formatDateTime: (iso) => `${dateTime.format(new Date(iso))} UTC`,
    };
  }, [locale, setLocale]);

  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used inside <I18nProvider>");
  return value;
}
