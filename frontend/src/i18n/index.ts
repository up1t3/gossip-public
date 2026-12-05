import i18n, { normalizeLanguage } from './config';

type AutoDomTranslatorModule = typeof import('./autoDomTranslator');

let loadedTranslator: AutoDomTranslatorModule | null = null;
let translatorLoadPromise: Promise<AutoDomTranslatorModule> | null = null;

function loadAutoDomTranslator(): Promise<AutoDomTranslatorModule> {
  if (loadedTranslator) return Promise.resolve(loadedTranslator);
  if (!translatorLoadPromise) {
    translatorLoadPromise = import('./autoDomTranslator').then((mod) => {
      loadedTranslator = mod;
      return mod;
    });
  }
  return translatorLoadPromise;
}

export function stopAutoDomTranslator(): void {
  if (loadedTranslator) {
    loadedTranslator.stopAutoDomTranslator();
  }
}

export function translateUiText(raw: string, lang?: string): string {
  if (!raw || typeof raw !== 'string') return raw;
  const targetLang = normalizeLanguage(lang ?? i18n.language);
  if (targetLang === 'ru') return raw;
  if (loadedTranslator) {
    return loadedTranslator.translateUiText(raw, targetLang);
  }
  if (typeof window !== 'undefined') {
    void loadAutoDomTranslator();
  }
  return raw;
}

function syncAutoDomTranslatorForLang(lang?: string): void {
  if (typeof window === 'undefined') return;
  const activeLang = normalizeLanguage(lang ?? i18n.language);
  if (activeLang === 'ru') {
    stopAutoDomTranslator();
    return;
  }
  void loadAutoDomTranslator().then(async (mod) => {
    if (normalizeLanguage(i18n.language) === 'ru') return;
    await mod.ensureDomDict(activeLang);
    if (normalizeLanguage(i18n.language) === 'ru') return;
    mod.initAutoDomTranslator();
    if (typeof document !== 'undefined' && document.body) {
      mod.applyDomTranslations(document.body, i18n.language);
    }
  });
}

if (typeof window !== 'undefined') {
  syncAutoDomTranslatorForLang(i18n.language);
  i18n.on('languageChanged', syncAutoDomTranslatorForLang);
}

export default i18n;
export * from './config';
export * from './languages';
export * from './types';
export * from './hooks/useRtl';

