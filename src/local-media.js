// 사용자가 직접 넣은 음원·가사를 이 기기(IndexedDB)에만 저장합니다.
// 저장소(git)에는 올라가지 않으므로 개인 테스트용으로만 쓰세요.

const DB = 'hum-media', STORE = 'songs';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = () => reject(t.error);
  });
}

/** { audio?: Blob, audioName?: string, lyricsText?: string } */
export async function loadMedia(id) {
  let m = {};
  try { m = (await tx('readonly', (s) => s.get(id))) || {}; } catch { /* 저장소 사용 불가 */ }
  // 로컬 실행 시 assets/media/<id>.(mp3|m4a) / .lrc 도 사용 (gitignore 됨)
  if (!m.audio) {
    for (const ext of ['mp3', 'm4a', 'wav']) {
      try {
        const r = await fetch(`assets/media/${id}.${ext}`);
        if (r.ok && (r.headers.get('content-type') || '').startsWith('audio')) { m.audio = await r.blob(); m.audioName = `${id}.${ext}`; break; }
      } catch { break; }
    }
  }
  if (!m.lyricsText) {
    try { const r = await fetch(`assets/media/${id}.lrc`); if (r.ok) m.lyricsText = await r.text(); } catch { /* 없음 */ }
  }
  return m;
}

export async function saveMedia(id, patch) {
  const cur = await loadMedia(id).catch(() => ({}));
  const next = { ...cur, ...patch };
  await tx('readwrite', (s) => s.put(next, id));
  return next;
}

export async function clearMedia(id) {
  await tx('readwrite', (s) => s.delete(id));
}

// ---------------------------------------------------------------- LRC
const TS = /\[(\d{1,2}):(\d{1,2}(?:\.\d{1,3})?)\]/g;

/** LRC 또는 일반 텍스트 → { timed, lines: [{t?, text}] } */
export function parseLyrics(text) {
  const lines = [];
  let timed = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (/^\[(ar|ti|al|by|offset|length|re|ve):/i.test(raw.trim())) continue;
    const stamps = [...raw.matchAll(TS)];
    const body = raw.replace(TS, '').trim();
    if (stamps.length) {
      timed = true;
      for (const m of stamps) lines.push({ t: +m[1] * 60 + +m[2], text: body });
    } else if (body) {
      lines.push({ text: body });
    }
  }
  if (timed) {
    const out = lines.filter((l) => l.t != null).sort((a, b) => a.t - b.t);
    return { timed: true, lines: out };
  }
  return { timed: false, lines };
}

/** 타이밍이 있는 줄 → 노래 부르기 화면 형식 [{t, d, text}] (빈 줄은 간주 처리) */
export function toTimeline(lines, durationSec) {
  const out = [];
  lines.forEach((l, i) => {
    if (!l.text) return;
    const next = lines[i + 1]?.t ?? durationSec ?? l.t + 5;
    out.push({ t: l.t, d: Math.max(0.5, Math.min(next - l.t, 10)), text: l.text });
  });
  return out;
}

export function toLRC(lines, meta = {}) {
  const ts = (t) => {
    const m = Math.floor(t / 60), s = t - m * 60;
    return `[${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}]`;
  };
  const head = [meta.title && `[ti:${meta.title}]`, meta.artist && `[ar:${meta.artist}]`].filter(Boolean);
  return [...head, ...lines.map((l) => `${ts(l.t)}${l.text}`)].join('\n');
}
