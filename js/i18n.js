// 한국어 / English
const STRINGS = {
  ko: {
    pageTitle: '바스락 — 가을 인도 낙엽 밟기',
    metaDescription: '가을 인도를 걸으며 낙엽을 밟는 1인칭 산책 게임',
    title: '바스락',
    lede: '가을 인도를 걸으며 낙엽을 밟아 보세요.<br>어떤 잎이 제일 바삭할지는 밟아 봐야 알아요.',
    sound: '🎧 소리를 켜고 하면 훨씬 좋아요',
    loading: '불러오는 중…',
    loadingPct: '불러오는 중… {n}%',
    start: '산책 시작',
    resume: '계속 걷기',
    loadFail: '불러오기 실패 — 새로고침해 주세요',
    hintDesktop: 'WASD 걷기 · 끌어서 둘러보기 · 클릭으로 꾹 밟기 · Shift 빨리 걷기 · ESC 일시정지',
    hintTouch: '왼쪽 스틱으로 걷기 · 화면 끌어서 둘러보기 · 톡 쳐서 꾹 밟기',
  },
  en: {
    pageTitle: 'Rustle — an autumn walk on crunchy leaves',
    metaDescription: 'A first-person autumn stroll where you step on crunchy fallen leaves',
    title: 'Rustle',
    lede: 'Take an autumn walk and step on the fallen leaves.<br>You won’t know which one is the crunchiest until you try.',
    sound: '🎧 Much better with the sound on',
    loading: 'Loading…',
    loadingPct: 'Loading… {n}%',
    start: 'Start walking',
    resume: 'Keep walking',
    loadFail: 'Couldn’t load — please refresh',
    hintDesktop: 'WASD to walk · Drag to look around · Click to stomp · Shift to walk faster · ESC to pause',
    hintTouch: 'Left stick to walk · Drag to look around · Tap to stomp',
  },
};

// 주소의 ?lang= (심심풀이닷컴이 넘겨줌) → 저장된 선택 → 브라우저 언어
const pick = code => {
  const short = String(code || '').toLowerCase().slice(0, 2);
  if (!short) return null;
  return STRINGS[short] ? short : 'en'; // 한국어 말고 다른 언어면 영어로
};
let saved = null;
try { saved = localStorage.getItem('leaf-lang'); } catch { /* 무시 */ }
let lang = pick(new URLSearchParams(location.search).get('lang')) || (STRINGS[saved] ? saved : null)
  || ((navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en');
const listeners = new Set();

export function t(key, vars) {
  let text = STRINGS[lang][key] ?? STRINGS.ko[key] ?? key;
  if (vars) text = text.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  return text;
}
export const getLang = () => lang;
export function setLang(next) {
  if (!STRINGS[next] || next === lang) return;
  lang = next;
  try { localStorage.setItem('leaf-lang', next); } catch { /* 무시 */ }
  applyStatic();
  listeners.forEach(fn => fn(next));
}
export const onLang = fn => listeners.add(fn);

export function applyStatic() {
  document.documentElement.lang = lang;
  document.title = t('pageTitle');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('metaDescription'));
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
  document.querySelectorAll('.lang button').forEach(b => b.classList.toggle('on', b.dataset.lang === lang));
}
