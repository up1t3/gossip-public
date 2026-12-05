import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

// Static RU bundle only; non-RU languages are lazy-loaded dynamically on demand
import ruCommon from './locales/ru/common.json';
import ruAuth from './locales/ru/auth.json';
import ruChat from './locales/ru/chat.json';
import ruWallet from './locales/ru/wallet.json';
import ruPulse from './locales/ru/pulse.json';
import ruSettings from './locales/ru/settings.json';
import ruLanding from './locales/ru/landing.json';
import ruCalls from './locales/ru/calls.json';
import ruQuest from './locales/ru/quest.json';
import ruTransports from './locales/ru.json';

import { SupportedLanguage, LanguageMeta } from './types';
import { SUPPORTED_LANGUAGES, RTL_LANGUAGES, LANGUAGES_META } from './languages';

export type { SupportedLanguage, LanguageMeta };
export { SUPPORTED_LANGUAGES, RTL_LANGUAGES, LANGUAGES_META };

export const I18N_NAMESPACES = [
  'common',
  'auth',
  'chat',
  'wallet',
  'pulse',
  'settings',
  'landing',
  'calls',
  'quest',
  'transports',
] as const;

type NonRuLanguage = Exclude<SupportedLanguage, 'ru'>;
type NamespaceKey = (typeof I18N_NAMESPACES)[number];

const NAMESPACE_LOADERS: Record<NonRuLanguage, Record<NamespaceKey, () => Promise<{ default: Record<string, any> }>>> = {
  en: {
    common: () => import('./locales/en/common.json'),
    auth: () => import('./locales/en/auth.json'),
    chat: () => import('./locales/en/chat.json'),
    wallet: () => import('./locales/en/wallet.json'),
    pulse: () => import('./locales/en/pulse.json'),
    settings: () => import('./locales/en/settings.json'),
    landing: () => import('./locales/en/landing.json'),
    calls: () => import('./locales/en/calls.json'),
    quest: () => import('./locales/en/quest.json'),
    transports: () => import('./locales/en.json'),
  },
  es: {
    common: () => import('./locales/es/common.json'),
    auth: () => import('./locales/es/auth.json'),
    chat: () => import('./locales/es/chat.json'),
    wallet: () => import('./locales/es/wallet.json'),
    pulse: () => import('./locales/es/pulse.json'),
    settings: () => import('./locales/es/settings.json'),
    landing: () => import('./locales/es/landing.json'),
    calls: () => import('./locales/es/calls.json'),
    quest: () => import('./locales/es/quest.json'),
    transports: () => import('./locales/es.json'),
  },
  zh: {
    common: () => import('./locales/zh/common.json'),
    auth: () => import('./locales/zh/auth.json'),
    chat: () => import('./locales/zh/chat.json'),
    wallet: () => import('./locales/zh/wallet.json'),
    pulse: () => import('./locales/zh/pulse.json'),
    settings: () => import('./locales/zh/settings.json'),
    landing: () => import('./locales/zh/landing.json'),
    calls: () => import('./locales/zh/calls.json'),
    quest: () => import('./locales/zh/quest.json'),
    transports: () => import('./locales/zh.json'),
  },
  ar: {
    common: () => import('./locales/ar/common.json'),
    auth: () => import('./locales/ar/auth.json'),
    chat: () => import('./locales/ar/chat.json'),
    wallet: () => import('./locales/ar/wallet.json'),
    pulse: () => import('./locales/ar/pulse.json'),
    settings: () => import('./locales/ar/settings.json'),
    landing: () => import('./locales/ar/landing.json'),
    calls: () => import('./locales/ar/calls.json'),
    quest: () => import('./locales/ar/quest.json'),
    transports: () => import('./locales/ar.json'),
  },
  fa: {
    common: () => import('./locales/fa/common.json'),
    auth: () => import('./locales/fa/auth.json'),
    chat: () => import('./locales/fa/chat.json'),
    wallet: () => import('./locales/fa/wallet.json'),
    pulse: () => import('./locales/fa/pulse.json'),
    settings: () => import('./locales/fa/settings.json'),
    landing: () => import('./locales/fa/landing.json'),
    calls: () => import('./locales/fa/calls.json'),
    quest: () => import('./locales/fa/quest.json'),
    transports: () => import('./locales/fa.json'),
  },
  fr: {
    common: () => import('./locales/fr/common.json'),
    auth: () => import('./locales/fr/auth.json'),
    chat: () => import('./locales/fr/chat.json'),
    wallet: () => import('./locales/fr/wallet.json'),
    pulse: () => import('./locales/fr/pulse.json'),
    settings: () => import('./locales/fr/settings.json'),
    landing: () => import('./locales/fr/landing.json'),
    calls: () => import('./locales/fr/calls.json'),
    quest: () => import('./locales/fr/quest.json'),
    transports: () => import('./locales/fr.json'),
  },
  de: {
    common: () => import('./locales/de/common.json'),
    auth: () => import('./locales/de/auth.json'),
    chat: () => import('./locales/de/chat.json'),
    wallet: () => import('./locales/de/wallet.json'),
    pulse: () => import('./locales/de/pulse.json'),
    settings: () => import('./locales/de/settings.json'),
    landing: () => import('./locales/de/landing.json'),
    calls: () => import('./locales/de/calls.json'),
    quest: () => import('./locales/de/quest.json'),
    transports: () => import('./locales/de.json'),
  },
};

export const resources: Partial<Record<SupportedLanguage, Record<NamespaceKey, any>>> & {
  ru: Record<NamespaceKey, any>;
} = {
  ru: { common: ruCommon, auth: ruAuth, chat: ruChat, wallet: ruWallet, pulse: ruPulse, settings: ruSettings, landing: ruLanding, calls: ruCalls, quest: ruQuest, transports: ruTransports },
};

export async function loadLanguageResources(lang: SupportedLanguage): Promise<Record<NamespaceKey, any>> {
  if (lang === 'ru') {
    return resources.ru;
  }
  const loaders = NAMESPACE_LOADERS[lang];
  const entries = await Promise.all(
    I18N_NAMESPACES.map(async (ns) => {
      const mod = await loaders[ns]();
      const data = mod?.default ?? mod;
      if (!i18n.hasResourceBundle(lang, ns)) {
        i18n.addResourceBundle(lang, ns, data, true, true);
      }
      return [ns, data] as const;
    })
  );
  return Object.fromEntries(entries) as Record<NamespaceKey, any>;
}

export const normalizeLanguage = (lang?: string | null): SupportedLanguage => {
  if (!lang || typeof lang !== 'string') return 'ru';
  const clean = lang.trim().toLowerCase();
  if (SUPPORTED_LANGUAGES.includes(clean as SupportedLanguage)) {
    return clean as SupportedLanguage;
  }
  const base = clean.split('-')[0].split('_')[0];
  if (SUPPORTED_LANGUAGES.includes(base as SupportedLanguage)) {
    return base as SupportedLanguage;
  }
  if (['uk', 'be', 'kk', 'uz', 'ky', 'tg', 'hy', 'az'].includes(base)) {
    return 'ru';
  }
  return 'en';
};

export const detectBestInitialLanguage = (): SupportedLanguage => {
  if (typeof window === 'undefined') return 'ru';

  // 1. URL query parameter (?lang= or ?hl=)
  try {
    if (window.location && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const urlLang = params.get('lang') || params.get('hl');
      if (urlLang) return normalizeLanguage(urlLang);
    }
  } catch (e) {}

  // 2. Explicit user choice in localStorage
  try {
    const saved =
      localStorage.getItem('gossip_language') ||
      localStorage.getItem('gossip_lang') ||
      localStorage.getItem('i18nextLng');
    if (saved) return normalizeLanguage(saved);
  } catch (e) {}

  // 3. Browser languages (navigator.languages + navigator.language)
  const navLangs: string[] = [];
  if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
      navLangs.push(...navigator.languages);
    }
    if (navigator.language) {
      navLangs.push(navigator.language);
    }
  }

  for (const raw of navLangs) {
    if (!raw) continue;
    const base = raw.trim().toLowerCase().split('-')[0].split('_')[0];
    if (SUPPORTED_LANGUAGES.includes(base as SupportedLanguage) && base !== 'en') {
      return base as SupportedLanguage;
    }
    if (['uk', 'be', 'kk', 'uz', 'ky', 'tg', 'hy', 'az'].includes(base)) {
      return 'ru';
    }
  }

  if (navLangs.length > 0) {
    return normalizeLanguage(navLangs[0]);
  }
  return 'en';
};

export const SEO_META_BY_LANG: Record<SupportedLanguage, { title: string; description: string; locale: string }> = {
  ru: {
    title: 'Gossip — Суверенный Защищенный Мессенджер | Постквантовое Шифрование, BLE Mesh & Кошелек',
    description: 'Суверенный мессенджер с постквантовым шифрованием ML-KEM-768, автономным радиоконтуром BLE Mesh без интернета, кошельком TON/USDT и ZK-эскроу сделок.',
    locale: 'ru_RU',
  },
  en: {
    title: 'Gossip — Sovereign Post-Quantum Messenger | Offline BLE Mesh & Zero-Knowledge Escrow',
    description: 'Open-core sovereign messenger with NIST FIPS 203 ML-KEM-768 encryption, offline Bluetooth Mesh radio (up to 10km), non-custodial TON/USDT wallet, and Halo2 ZK escrow.',
    locale: 'en_US',
  },
  es: {
    title: 'Gossip — Mensajero Soberano Post-Cuántico | Red BLE Mesh Offline y Billetera ZK',
    description: 'Mensajero soberano con cifrado post-cuántico ML-KEM-768, radio Bluetooth Mesh sin internet, billetera TON/USDT integrada y contratos de depósito en garantía ZK.',
    locale: 'es_ES',
  },
  zh: {
    title: 'Gossip — 主权后量子加密通讯 | 离线蓝牙 Mesh 网络与零知识证明托管钱包',
    description: '采用 NIST FIPS 203 ML-KEM-768 后量子端到端加密、断网 BLE Mesh 无线电中继、内置非托管 TON/USDT 钱包与 Halo2 零知识证明智能托管的主权通讯平台。',
    locale: 'zh_CN',
  },
  ar: {
    title: 'Gossip — تطبيق مراسلة سيادي ما بعد الكم | شبكة بلوتوث Mesh بدون إنترنت ومحفظة معرفة صفرية',
    description: 'منصة تواصل سيادية بتشفير ما بعد الكم ML-KEM-768، واتصال لاسلكي عبر البلوتوث BLE Mesh أثناء انقطاع الإنترنت، ومحفظة TON/USDT مدمجة مع ضمان ذكي ببراهين المعرفة الصفرية.',
    locale: 'ar_SA',
  },
  fa: {
    title: 'Gossip — پیام‌رسان مستقل پسا-کوانتومی | شبکه بلوتوث Mesh آفلاین و کیف پول دانش صفر',
    description: 'پیام‌رسان امن با رمزنگاری پسا-کوانتومی ML-KEM-768، ارتباط رادیویی BLE Mesh بدون اینترنت و فیلترینگ، کیف پول غیرحضانتی TON/USDT و قرارداد امانی دانش صفر Halo2.',
    locale: 'fa_IR',
  },
  fr: {
    title: 'Gossip — Messagerie Souveraine Post-Quantique | Réseau BLE Mesh Hors-Ligne & Portefeuille ZK',
    description: 'Plateforme souveraine avec chiffrement post-quantique ML-KEM-768, radio Bluetooth Mesh sans internet, portefeuille TON/USDT non-custodial et séquestre intelligent Halo2 ZK.',
    locale: 'fr_FR',
  },
  de: {
    title: 'Gossip — Souveräner Post-Quanten-Messenger | Offline BLE-Mesh & Zero-Knowledge-Wallet',
    description: 'Souveräne Kommunikationsplattform mit post-quantensicherer ML-KEM-768-Verschlüsselung, Offline-Bluetooth-Mesh-Funknetz, integriertem TON/USDT-Wallet und Halo2-ZK-Treuhand.',
    locale: 'de_DE',
  },
};

export const applyLanguage = (lang: string) => {
  const normalizedLang = normalizeLanguage(lang);
  const isRtl = RTL_LANGUAGES.includes(normalizedLang);
  const dir = isRtl ? 'rtl' : 'ltr';

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = normalizedLang;
    document.documentElement.dir = dir;
    if (document.documentElement.classList) {
      if (isRtl) {
        document.documentElement.classList.add('rtl');
      } else {
        document.documentElement.classList.remove('rtl');
      }
    }
    const seo = SEO_META_BY_LANG[normalizedLang] || SEO_META_BY_LANG.en;
    if (typeof document.title === 'string') {
      document.title = seo.title;
    }
    if (typeof document.querySelector === 'function') {
      const setMeta = (selector: string, content: string) => {
        const el = document.querySelector(selector);
        if (el && typeof el.setAttribute === 'function') {
          el.setAttribute('content', content);
        }
      };
      setMeta('meta[name="title"]', seo.title);
      setMeta('meta[name="description"]', seo.description);
      setMeta('meta[property="og:title"]', seo.title);
      setMeta('meta[property="og:description"]', seo.description);
      setMeta('meta[property="og:locale"]', seo.locale);
      setMeta('meta[name="twitter:title"]', seo.title);
      setMeta('meta[name="twitter:description"]', seo.description);
    }
  }

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('i18nextLng', normalizedLang);
    localStorage.setItem('gossip_language', normalizedLang);
    localStorage.setItem('gossip_lang', normalizedLang);
  }
};

const lazyLocaleBackend = {
  type: 'backend' as const,
  init() {},
  read(language: string, namespace: string, callback: (err: any, data?: any) => void) {
    const lang = normalizeLanguage(language);
    if (lang === 'ru') {
      callback(null, (resources.ru as Record<string, any>)[namespace] || {});
      return;
    }
    const loader = NAMESPACE_LOADERS[lang]?.[namespace as NamespaceKey];
    if (!loader) {
      callback(null, {});
      return;
    }
    loader()
      .then((mod) => callback(null, mod?.default ?? mod))
      .catch((err) => callback(err, null));
  },
};

const initialDetectedLanguage = detectBestInitialLanguage();

i18n
  .use(lazyLocaleBackend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    partialBundledLanguages: true,
    lng: initialDetectedLanguage,
    fallbackLng: (code: string) => (normalizeLanguage(code) === 'ru' ? ['ru'] : ['en']),
    supportedLngs: SUPPORTED_LANGUAGES,
    ns: [...I18N_NAMESPACES],
    defaultNS: 'common',
    fallbackNS: 'common',
    interpolation: {
      escapeValue: false, // React already escapes values
    },
    detection: {
      order: ['querystring', 'localStorage', 'navigator', 'htmlTag'],
      lookupQuerystring: 'lang',
      lookupLocalStorage: 'gossip_language',
      caches: ['localStorage'],
    },
    react: {
      useSuspense: false, // Prevents blank screens during SSR or dynamic loads
    },
  });

// Listen to language change to update DOM dir and lang
i18n.on('languageChanged', (lang) => {
  applyLanguage(lang);
});

// Initial apply
if (typeof window !== 'undefined') {
  applyLanguage(initialDetectedLanguage);
}

export default i18n;
