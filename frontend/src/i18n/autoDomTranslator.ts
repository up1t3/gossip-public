/**
 * Lazy DOM Localization Engine for Gossip / Boltalka.
 * Loads only the active target language dictionary on demand (0 KB for 'ru')
 * and coalesces MutationObserver walks via requestIdleCallback / 50ms batching.
 */
import i18n, { type SupportedLanguage } from './config';

type TargetLang = Exclude<SupportedLanguage, 'ru'>;
type RawDomDict = { exact: Record<string, string>; regex: string[][] };
type CompiledDomDict = { exact: Map<string, string>; regex: Array<[RegExp, string]> };
type TextRecord = { raw: string; translated: string };

const DICT_LOADERS: Record<TargetLang, () => Promise<{ default: RawDomDict } | RawDomDict>> = {
  en: () => import('./dom-dicts/en.json'),
  es: () => import('./dom-dicts/es.json'),
  zh: () => import('./dom-dicts/zh.json'),
  ar: () => import('./dom-dicts/ar.json'),
  fa: () => import('./dom-dicts/fa.json'),
  fr: () => import('./dom-dicts/fr.json'),
  de: () => import('./dom-dicts/de.json'),
};

const CYRILLIC_RE = /[А-Яа-яЁё]/;
const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label'] as const;
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'TEXTAREA']);
const dictCache = new Map<TargetLang, CompiledDomDict>();
const dictPromises = new Map<TargetLang, Promise<CompiledDomDict | null>>();
const textNodeMemory = new WeakMap<Text, TextRecord>();
const attrMemory = new WeakMap<Element, Record<string, TextRecord>>();

function normalizeLang(lang?: string): SupportedLanguage {
  const raw = (lang || i18n.language || 'ru').toLowerCase().split('-')[0];
  return raw in DICT_LOADERS ? (raw as TargetLang) : 'ru';
}

function compileDict(raw: RawDomDict): CompiledDomDict {
  const regex: Array<[RegExp, string]> = [];
  for (let i = 0; i < (raw.regex?.length || 0); i++) {
    const pair = raw.regex[i];
    if (pair && pair.length >= 2) regex.push([new RegExp(pair[0]), pair[1]]);
  }
  return { exact: new Map<string, string>(Object.entries(raw.exact || {})), regex };
}

function tryLoadNodeDictSync(lang: TargetLang): CompiledDomDict | null {
  const proc = (globalThis as { process?: { versions?: { node?: string }; getBuiltinModule?: (id: string) => unknown; cwd?: () => string } }).process;
  if (!proc?.versions?.node || typeof proc.getBuiltinModule !== 'function') return null;
  try {
    const fs = proc.getBuiltinModule('node:fs') as { readFileSync: (p: string, e: string) => string; existsSync: (p: string) => boolean };
    const path = proc.getBuiltinModule('node:path') as { dirname: (p: string) => string; resolve: (...p: string[]) => string };
    const url = proc.getBuiltinModule('node:url') as { fileURLToPath: (u: string) => string };
    const baseDir = import.meta.url.startsWith('file://') ? path.dirname(url.fileURLToPath(import.meta.url)) : path.resolve(proc.cwd?.() || '.', 'frontend/src/i18n');
    const dictPath = path.resolve(baseDir, 'dom-dicts', `${lang}.json`);
    if (!fs.existsSync(dictPath)) return null;
    const compiled = compileDict(JSON.parse(fs.readFileSync(dictPath, 'utf8')) as RawDomDict);
    dictCache.set(lang, compiled);
    return compiled;
  } catch { return null; }
}

/** Preloads and compiles the active target language dictionary (no-op for 'ru'). */
export function ensureDomDict(lang?: string): Promise<CompiledDomDict | null> {
  const targetLang = normalizeLang(lang);
  if (targetLang === 'ru') return Promise.resolve(null);
  const cached = dictCache.get(targetLang) ?? tryLoadNodeDictSync(targetLang);
  if (cached) return Promise.resolve(cached);
  let pending = dictPromises.get(targetLang);
  if (!pending) {
    pending = DICT_LOADERS[targetLang]()
      .then((mod) => {
        const compiled = compileDict(('default' in mod ? mod.default : mod) as RawDomDict);
        dictCache.set(targetLang, compiled);
        if (observerInitialized && normalizeLang(i18n.language) === targetLang && typeof document !== 'undefined' && document.body) applyDomTranslations(document.body, targetLang);
        return compiled;
      })
      .catch(() => null)
      .finally(() => dictPromises.delete(targetLang));
    dictPromises.set(targetLang, pending);
  }
  return pending;
}

function getDictSync(lang: TargetLang): CompiledDomDict | null {
  const cached = dictCache.get(lang) ?? tryLoadNodeDictSync(lang);
  if (cached) return cached;
  void ensureDomDict(lang);
  return null;
}

/** Translates a Russian UI string or dynamic template output into the target language. */
export function translateUiText(raw: string, lang?: string): string {
  if (!raw || typeof raw !== 'string') return raw;
  const targetLang = normalizeLang(lang);
  if (targetLang === 'ru' || !CYRILLIC_RE.test(raw)) return raw;
  const dict = getDictSync(targetLang);
  if (!dict) return raw;
  const lead = raw.match(/^\s*/)?.[0] ?? '', trail = raw.match(/\s*$/)?.[0] ?? '', trimmed = raw.trim();
  if (!trimmed) return raw;
  const exactMatch = dict.exact.get(trimmed) ?? dict.exact.get(trimmed.replace(/\s+/g, ' '));
  if (exactMatch !== undefined) return lead + exactMatch + trail;
  const outer = trimmed.match(/^([•·—\-–(\[\s«"']*)([\s\S]*?)([)\].,:;!?»"'\s]*)$/);
  if (outer && (outer[1] || outer[3]) && dict.exact.has(outer[2])) return lead + outer[1] + dict.exact.get(outer[2])! + outer[3] + trail;
  for (let p = 0; p < dict.regex.length; p++) {
    const [re, target] = dict.regex[p], m = trimmed.match(re);
    if (m) {
      let out = target;
      for (let i = 1; i < m.length; i++) out = out.split('$' + i).join(m[i] !== undefined ? translateUiText(m[i], targetLang) : '');
      return lead + out + trail;
    }
  }
  return raw;
}

function resolveSourceRaw(currentVal: string, mem?: TextRecord): string | null {
  if (mem) return currentVal === mem.translated ? mem.raw : (CYRILLIC_RE.test(currentVal) ? currentVal : null);
  return CYRILLIC_RE.test(currentVal) ? currentVal : null;
}

function processTextNode(node: Text, lang: SupportedLanguage): void {
  const parent = node.parentElement;
  if (parent && (SKIP_TAGS.has(parent.tagName) || parent.isContentEditable || parent.closest('[contenteditable="true"], [data-no-auto-i18n="true"]'))) return;
  const currentVal = node.nodeValue || '', mem = textNodeMemory.get(node), sourceRaw = resolveSourceRaw(currentVal, mem);
  if (sourceRaw === null) return;
  const nextVal = lang === 'ru' ? sourceRaw : translateUiText(sourceRaw, lang);
  if (nextVal !== currentVal) node.nodeValue = nextVal;
  if (lang === 'ru' || nextVal !== sourceRaw || mem) textNodeMemory.set(node, { raw: sourceRaw, translated: nextVal });
}

function processElementAttrs(el: Element, lang: SupportedLanguage): void {
  if (SKIP_TAGS.has(el.tagName)) return;
  let rec = attrMemory.get(el);
  for (let i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
    const attr = TRANSLATABLE_ATTRS[i], currentVal = el.getAttribute(attr);
    if (currentVal === null) continue;
    const saved = rec?.[attr], sourceRaw = resolveSourceRaw(currentVal, saved);
    if (sourceRaw === null) continue;
    const nextVal = lang === 'ru' ? sourceRaw : translateUiText(sourceRaw, lang);
    if (nextVal !== currentVal) el.setAttribute(attr, nextVal);
    if (lang === 'ru' || nextVal !== sourceRaw || saved) { if (!rec) { rec = {}; attrMemory.set(el, rec); } rec[attr] = { raw: sourceRaw, translated: nextVal }; }
  }
}

/** Walks a DOM subtree and applies reversible text and attribute translations. */
export function applyDomTranslations(root: Node = typeof document !== 'undefined' ? document.body : (null as unknown as Node), lang?: string): void {
  if (!root || typeof document === 'undefined') return;
  const activeLang = normalizeLang(lang);
  if (activeLang !== 'ru' && !getDictSync(activeLang)) return;
  if (root.nodeType === Node.TEXT_NODE) { processTextNode(root as Text, activeLang); return; }
  if (root.nodeType === Node.ELEMENT_NODE) processElementAttrs(root as Element, activeLang);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let current = walker.nextNode(); current; current = walker.nextNode()) {
    if (current.nodeType === Node.TEXT_NODE) processTextNode(current as Text, activeLang);
    else if (current.nodeType === Node.ELEMENT_NODE) processElementAttrs(current as Element, activeLang);
  }
}

let observerInitialized = false, activeObserver: MutationObserver | null = null;
let languageChangedHandler: ((newLang: string) => void) | null = null, domReadyHandler: (() => void) | null = null;
let origWindowConfirm: ((message?: string) => boolean) | null = null;
let pendingFlush: { id: number; kind: 'idle' | 'timeout' } | null = null;
const pending = { texts: new Set<Text>(), attrs: new Set<Element>(), subtrees: new Set<Node>() };

function clearPendingFlush(): void {
  if (pendingFlush && typeof window !== 'undefined') {
    if (pendingFlush.kind === 'idle' && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(pendingFlush.id);
    else window.clearTimeout(pendingFlush.id);
  }
  pendingFlush = null; pending.texts.clear(); pending.attrs.clear(); pending.subtrees.clear();
}

function flushPendingMutations(): void {
  pendingFlush = null;
  const subtrees = Array.from(pending.subtrees), texts = Array.from(pending.texts), attrs = Array.from(pending.attrs);
  pending.subtrees.clear(); pending.texts.clear(); pending.attrs.clear();
  const activeLang = normalizeLang(i18n.language);
  if (!observerInitialized || activeLang === 'ru') return;
  if (typeof document !== 'undefined' && document.body && subtrees.includes(document.body)) applyDomTranslations(document.body, activeLang);
  else {
    for (let i = 0; i < subtrees.length; i++) applyDomTranslations(subtrees[i], activeLang);
    for (let i = 0; i < texts.length; i++) processTextNode(texts[i], activeLang);
    for (let i = 0; i < attrs.length; i++) processElementAttrs(attrs[i], activeLang);
  }
  activeObserver?.takeRecords?.();
}

function scheduleFlush(): void {
  if (pendingFlush || typeof window === 'undefined') return;
  pendingFlush = typeof window.requestIdleCallback === 'function'
    ? { kind: 'idle', id: window.requestIdleCallback(flushPendingMutations, { timeout: 50 }) }
    : { kind: 'timeout', id: window.setTimeout(flushPendingMutations, 50) };
}

/** Disconnects the MutationObserver, cancels queued batches, and restores Russian DOM strings. */
export function stopAutoDomTranslator(): void {
  clearPendingFlush(); activeObserver?.disconnect(); activeObserver = null;
  if (languageChangedHandler) { i18n.off('languageChanged', languageChangedHandler); languageChangedHandler = null; }
  if (typeof document !== 'undefined') {
    if (domReadyHandler) { document.removeEventListener('DOMContentLoaded', domReadyHandler); domReadyHandler = null; }
    if (document.body) applyDomTranslations(document.body, 'ru');
  }
  if (typeof window !== 'undefined' && origWindowConfirm) { window.confirm = origWindowConfirm; origWindowConfirm = null; }
  observerInitialized = false;
}

/** Starts coalesced MutationObserver DOM localization for non-Russian languages. */
export function initAutoDomTranslator(): void {
  if (observerInitialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  const initialLang = normalizeLang(i18n.language);
  if (initialLang === 'ru') return;
  observerInitialized = true;
  void ensureDomDict(initialLang);
  if (typeof window.confirm === 'function' && !(window.confirm as unknown as { __i18nWrapped?: boolean }).__i18nWrapped) {
    origWindowConfirm = window.confirm;
    const baseConfirm = origWindowConfirm, wrapped = (msg?: string): boolean => baseConfirm.call(window, msg ? translateUiText(msg, i18n.language) : msg);
    (wrapped as unknown as { __i18nWrapped?: boolean }).__i18nWrapped = true;
    window.confirm = wrapped;
  }
  activeObserver = new MutationObserver((mutations) => {
    if (normalizeLang(i18n.language) === 'ru') return;
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type === 'characterData' && m.target.nodeType === Node.TEXT_NODE) pending.texts.add(m.target as Text);
      else if (m.type === 'attributes' && m.target.nodeType === Node.ELEMENT_NODE) pending.attrs.add(m.target as Element);
      else if (m.type === 'childList') for (let j = 0; j < m.addedNodes.length; j++) {
        const n = m.addedNodes[j];
        if (n.nodeType === Node.TEXT_NODE) pending.texts.add(n as Text);
        else if (n.nodeType === Node.ELEMENT_NODE) pending.subtrees.add(n);
      }
    }
    if (pending.texts.size || pending.attrs.size || pending.subtrees.size) scheduleFlush();
  });
  const bootDom = () => {
    if (!document.body || !activeObserver) return;
    applyDomTranslations(document.body, i18n.language);
    activeObserver.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...TRANSLATABLE_ATTRS] });
  };
  if (document.body) bootDom();
  else { domReadyHandler = bootDom; document.addEventListener('DOMContentLoaded', bootDom, { once: true }); }
  languageChangedHandler = (newLang: string) => {
    const nextLang = normalizeLang(newLang);
    if (nextLang === 'ru') { stopAutoDomTranslator(); return; }
    void ensureDomDict(nextLang).then(() => { if (observerInitialized && normalizeLang(i18n.language) === nextLang && document.body) applyDomTranslations(document.body, nextLang); });
  };
  i18n.on('languageChanged', languageChangedHandler);
}
