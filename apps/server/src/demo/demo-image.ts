/**
 * Deterministic flat illustrations for demo listings (no stock photos, no network).
 * Five scenes: living room, bedroom, kitchen, balcony view, building.
 */

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WALLS = ['#f3e9dc', '#e8eef2', '#efe6f3', '#e9f1e6', '#f6ede4', '#e6eef6', '#f2ece1'];
const ACCENTS = ['#e07a5f', '#3d5a80', '#81b29a', '#f2cc8f', '#9c89b8', '#ee6c4d', '#2a9d8f', '#e76f51'];
const WOODS = ['#c8a27c', '#b08968', '#d4b483', '#a47148'];
const SKIES = [
  ['#9fd3f5', '#e3f4ff'],
  ['#ffd6a5', '#fff1e0'],
  ['#a0c4ff', '#e7f0ff'],
  ['#bde0fe', '#f1f8ff'],
];

export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function pick<T>(r: () => number, list: T[]): T {
  return list[Math.floor(r() * list.length)] as T;
}

function windowFrame(x: number, y: number, w: number, h: number, sky: string[], frame: string): string {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="url(#sky)"/>
  <circle cx="${x + w * 0.75}" cy="${y + h * 0.3}" r="${w * 0.09}" fill="#fff7c2" opacity="0.9"/>
  <path d="M${x} ${y + h * 0.78} q${w * 0.25} -${h * 0.18} ${w * 0.5} 0 t${w * 0.5} 0 V${y + h} H${x}z" fill="#ffffff" opacity="0.5"/>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="none" stroke="${frame}" stroke-width="10"/>
  <line x1="${x + w / 2}" y1="${y}" x2="${x + w / 2}" y2="${y + h}" stroke="${frame}" stroke-width="8"/>
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>`;
}

function plant(x: number, y: number, s: number): string {
  return `<rect x="${x - 22 * s}" y="${y - 50 * s}" width="${44 * s}" height="${50 * s}" rx="${6 * s}" fill="#d9a066"/>
  <ellipse cx="${x - 18 * s}" cy="${y - 85 * s}" rx="${16 * s}" ry="${40 * s}" fill="#5c9e6e" transform="rotate(-20 ${x} ${y - 60 * s})"/>
  <ellipse cx="${x + 18 * s}" cy="${y - 90 * s}" rx="${16 * s}" ry="${44 * s}" fill="#4f8a60" transform="rotate(22 ${x} ${y - 60 * s})"/>
  <ellipse cx="${x}" cy="${y - 105 * s}" rx="${14 * s}" ry="${46 * s}" fill="#6db37f"/>`;
}

export function demoImage(id: string, n: number): string {
  const r = rng(hashSeed(`${id}:${n}`));
  const wall = pick(r, WALLS);
  const accent = pick(r, ACCENTS);
  const accent2 = pick(r, ACCENTS);
  const wood = pick(r, WOODS);
  const sky = pick(r, SKIES);
  const scene = n % 5;
  let body = '';
  if (scene === 0) {
    body = `<rect width="600" height="560" fill="${wall}"/><rect y="560" width="600" height="240" fill="${wood}"/>
    ${windowFrame(170, 110, 260, 230, sky, '#ffffff')}
    <rect x="70" y="430" width="400" height="120" rx="28" fill="${accent}"/>
    <rect x="50" y="470" width="60" height="110" rx="22" fill="${accent}" opacity="0.92"/>
    <rect x="430" y="470" width="60" height="110" rx="22" fill="${accent}" opacity="0.92"/>
    <rect x="80" y="520" width="380" height="70" rx="16" fill="${accent}" opacity="0.85"/>
    <rect x="120" y="455" width="80" height="60" rx="14" fill="${accent2}"/>
    <rect x="330" y="455" width="80" height="60" rx="14" fill="#ffffff" opacity="0.7"/>
    <ellipse cx="300" cy="690" rx="190" ry="40" fill="#ffffff" opacity="0.35"/>
    <rect x="215" y="610" width="170" height="16" rx="8" fill="#5b4636"/><rect x="230" y="626" width="10" height="50" fill="#5b4636"/><rect x="360" y="626" width="10" height="50" fill="#5b4636"/>
    <line x1="520" y1="300" x2="520" y2="560" stroke="#555" stroke-width="6"/><path d="M480 300 h80 l-20 -60 h-40z" fill="${accent2}"/>
    ${plant(110, 430, 1)}`;
  } else if (scene === 1) {
    body = `<rect width="600" height="580" fill="${wall}"/><rect y="580" width="600" height="220" fill="${wood}"/>
    ${windowFrame(360, 120, 180, 220, sky, '#ffffff')}
    <rect x="60" y="330" width="300" height="140" rx="18" fill="${wood}" opacity="0.9"/>
    <rect x="40" y="460" width="360" height="160" rx="22" fill="#ffffff"/>
    <rect x="40" y="520" width="360" height="100" rx="18" fill="${accent}"/>
    <rect x="70" y="420" width="120" height="60" rx="18" fill="#f7f7f7"/><rect x="210" y="420" width="120" height="60" rx="18" fill="#f7f7f7"/>
    <rect x="430" y="470" width="110" height="120" rx="10" fill="${wood}"/><rect x="445" y="500" width="80" height="8" rx="4" fill="#00000022"/>
    <path d="M470 470 v-50 h30 v50" fill="none" stroke="#666" stroke-width="5"/><path d="M450 425 h70 l-14 -44 h-42z" fill="${accent2}"/>
    <rect x="80" y="160" width="180" height="120" rx="8" fill="${accent2}" opacity="0.5"/><circle cx="170" cy="220" r="34" fill="#ffffff" opacity="0.6"/>`;
  } else if (scene === 2) {
    body = `<rect width="600" height="800" fill="${wall}"/>
    ${windowFrame(200, 110, 200, 170, sky, '#ffffff')}
    <rect x="0" y="300" width="600" height="20" fill="#cfd8dc"/>
    <g fill="${accent}"><rect x="30" y="60" width="140" height="190" rx="10"/><rect x="430" y="60" width="140" height="190" rx="10"/></g>
    <rect x="0" y="470" width="600" height="40" fill="#eceff1"/>
    <rect x="0" y="510" width="600" height="290" fill="${accent}" opacity="0.95"/>
    <g fill="#ffffff" opacity="0.25"><rect x="40" y="540" width="160" height="220" rx="8"/><rect x="220" y="540" width="160" height="220" rx="8"/><rect x="400" y="540" width="160" height="220" rx="8"/></g>
    <circle cx="120" cy="440" r="26" fill="#ffffff"/><rect x="250" y="400" width="12" height="70" fill="#b0bec5"/><path d="M256 400 q40 0 40 30" stroke="#b0bec5" stroke-width="10" fill="none"/>
    <rect x="420" y="420" width="90" height="50" rx="10" fill="${wood}"/>${plant(520, 470, 0.6)}`;
  } else if (scene === 3) {
    body = `<rect width="600" height="800" fill="url(#sky2)"/>
    <defs><linearGradient id="sky2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
    <circle cx="460" cy="160" r="60" fill="#fff3b0"/>
    <g fill="#90a4ae">${Array.from({ length: 9 }, (_, i) => {
      const h = 120 + Math.floor(r() * 240);
      return `<rect x="${i * 70 - 10}" y="${560 - h}" width="60" height="${h}" rx="4" opacity="${0.55 + r() * 0.35}"/>`;
    }).join('')}</g>
    <rect y="540" width="600" height="260" fill="${wood}"/>
    <g stroke="#ffffff" stroke-width="8">${Array.from({ length: 13 }, (_, i) => `<line x1="${i * 50}" y1="430" x2="${i * 50}" y2="560"/>`).join('')}</g>
    <rect y="420" width="600" height="16" fill="#ffffff"/>
    <rect x="90" y="600" width="140" height="18" rx="9" fill="${accent}"/><rect x="100" y="618" width="10" height="70" fill="${accent}"/><rect x="210" y="618" width="10" height="70" fill="${accent}"/>
    <circle cx="380" cy="640" r="46" fill="${accent2}"/>${plant(520, 600, 0.9)}`;
  } else {
    const rows = 5 + Math.floor(r() * 3);
    body = `<rect width="600" height="800" fill="url(#sky3)"/>
    <defs><linearGradient id="sky3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
    <rect x="110" y="${700 - rows * 90}" width="380" height="${rows * 90 + 100}" fill="#f5f0e8"/>
    ${Array.from({ length: rows }, (_, i) =>
      [0, 1, 2]
        .map(
          (c) =>
            `<rect x="${140 + c * 115}" y="${720 - rows * 90 + i * 90}" width="85" height="55" rx="4" fill="${r() > 0.3 ? '#8ecae6' : '#ffe8a3'}"/><rect x="${132 + c * 115}" y="${775 - rows * 90 + i * 90}" width="101" height="8" fill="${accent}"/>`,
        )
        .join(''),
    ).join('')}
    <rect y="760" width="600" height="40" fill="#78909c"/>${plant(70, 770, 1.1)}${plant(540, 770, 1)}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800" width="600" height="800">${body}</svg>`;
}
