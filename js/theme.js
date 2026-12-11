/**
 * Material 3 Expressive ダイナミックカラー生成 & 端末カラー/壁紙抽出エンジン
 */

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

function rgbToHex(r, g, b) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h *= 60;
  }
  return { h, s: s * 100, l: l * 100 };
}

function hsl(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s));
  const lig = Math.max(0, Math.min(100, l));
  return `hsl(${hue.toFixed(1)}, ${sat.toFixed(1)}%, ${lig.toFixed(1)}%)`;
}

function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const lig = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/**
 * ブラウザ/OSのシステムアクセントカラー（Chromebook Material You等）取得を試みる
 */
export function detectSystemAccentColor() {
  try {
    const probe = document.createElement('div');
    probe.style.color = 'AccentColor';
    probe.style.display = 'none';
    document.body.appendChild(probe);
    const computed = getComputedStyle(probe).color;
    document.body.removeChild(probe);

    const match = computed.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (!match) return null;
    const r = Number(match[1]);
    const g = Number(match[2]);
    const b = Number(match[3]);
    // 完全に無彩色（黒/白/グレー）だった場合はフォールバック
    const { s } = rgbToHsl(r, g, b);
    if (s < 8) return null;
    return rgbToHex(r, g, b);
  } catch {
    return null;
  }
}

/**
 * 壁紙や画像ファイルから代表的なシードカラーを抽出
 */
export function extractSeedColorFromImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('画像をデコードできませんでした'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const size = 48;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 128) continue;

          const { h, s, l } = rgbToHsl(r, g, b);
          if (l < 12 || l > 90) continue;
          const weight = s > 20 ? 2.5 : 0.4;
          const bucketKey = `${Math.round(h / 18) * 18}_${Math.round(s / 20) * 20}`;
          const prev = buckets.get(bucketKey) || { score: 0, rSum: 0, gSum: 0, bSum: 0, count: 0 };
          prev.score += weight;
          prev.rSum += r;
          prev.gSum += g;
          prev.bSum += b;
          prev.count += 1;
          buckets.set(bucketKey, prev);
        }

        let best = null;
        for (const entry of buckets.values()) {
          if (!best || entry.score > best.score) best = entry;
        }
        if (!best || best.count === 0) {
          resolve('#4f46e5');
          return;
        }
        resolve(rgbToHex(best.rSum / best.count, best.gSum / best.count, best.bSum / best.count));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function resolveIsDark(themeMode) {
  if (themeMode === 'dark') return true;
  if (themeMode === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyMaterial3Theme({ themeMode = 'auto', themeSource = 'system', seedColor = '#4f46e5' }) {
  let activeSeed = seedColor;
  if (themeSource === 'system') {
    const sysColor = detectSystemAccentColor();
    if (sysColor) activeSeed = sysColor;
  }

  const { r, g, b } = hexToRgb(activeSeed);
  const base = rgbToHsl(r, g, b);
  const h = base.h;
  const s = Math.max(38, Math.min(82, base.s || 62));
  const hSec = (h + 28) % 360;
  const hTer = (h + 150) % 360;
  const isDark = resolveIsDark(themeMode);

  const root = document.documentElement;
  root.dataset.theme = isDark ? 'dark' : 'light';

  const tokens = isDark
    ? {
        '--md-sys-color-primary': hsl(h, Math.min(90, s + 8), 78),
        '--md-sys-color-on-primary': hsl(h, s, 18),
        '--md-sys-color-primary-container': hsl(h, Math.max(36, s - 6), 30),
        '--md-sys-color-on-primary-container': hsl(h, 90, 92),
        '--md-sys-color-secondary': hsl(hSec, 44, 76),
        '--md-sys-color-on-secondary': hsl(hSec, 35, 20),
        '--md-sys-color-secondary-container': hsl(hSec, 30, 28),
        '--md-sys-color-on-secondary-container': hsl(hSec, 65, 90),
        '--md-sys-color-tertiary': hsl(hTer, 60, 76),
        '--md-sys-color-on-tertiary': hsl(hTer, 40, 18),
        '--md-sys-color-tertiary-container': hsl(hTer, 36, 28),
        '--md-sys-color-on-tertiary-container': hsl(hTer, 75, 90),
        '--md-sys-color-surface': hsl(h, 16, 9),
        '--md-sys-color-surface-dim': hsl(h, 18, 7),
        '--md-sys-color-surface-container-lowest': hsl(h, 18, 6),
        '--md-sys-color-surface-container-low': hsl(h, 16, 12),
        '--md-sys-color-surface-container': hsl(h, 15, 15),
        '--md-sys-color-surface-container-high': hsl(h, 14, 19),
        '--md-sys-color-surface-container-highest': hsl(h, 14, 24),
        '--md-sys-color-on-surface': hsl(h, 18, 92),
        '--md-sys-color-on-surface-variant': hsl(h, 12, 74),
        '--md-sys-color-outline': hsl(h, 10, 56),
        '--md-sys-color-outline-variant': hsl(h, 12, 28),
        '--md-sys-color-error': '#ffb4ab',
        '--md-sys-color-error-container': '#93000a',
        '--md-sys-color-on-error-container': '#ffdad6'
      }
    : {
        '--md-sys-color-primary': hsl(h, s, 42),
        '--md-sys-color-on-primary': '#ffffff',
        '--md-sys-color-primary-container': hsl(h, 88, 90),
        '--md-sys-color-on-primary-container': hsl(h, 70, 18),
        '--md-sys-color-secondary': hsl(hSec, 38, 44),
        '--md-sys-color-on-secondary': '#ffffff',
        '--md-sys-color-secondary-container': hsl(hSec, 60, 90),
        '--md-sys-color-on-secondary-container': hsl(hSec, 48, 20),
        '--md-sys-color-tertiary': hsl(hTer, 50, 40),
        '--md-sys-color-on-tertiary': '#ffffff',
        '--md-sys-color-tertiary-container': hsl(hTer, 70, 90),
        '--md-sys-color-on-tertiary-container': hsl(hTer, 52, 18),
        '--md-sys-color-surface': hsl(h, 24, 98),
        '--md-sys-color-surface-dim': hsl(h, 18, 92),
        '--md-sys-color-surface-container-lowest': '#ffffff',
        '--md-sys-color-surface-container-low': hsl(h, 24, 96),
        '--md-sys-color-surface-container': hsl(h, 22, 93),
        '--md-sys-color-surface-container-high': hsl(h, 20, 90),
        '--md-sys-color-surface-container-highest': hsl(h, 18, 86),
        '--md-sys-color-on-surface': hsl(h, 22, 12),
        '--md-sys-color-on-surface-variant': hsl(h, 14, 34),
        '--md-sys-color-outline': hsl(h, 12, 48),
        '--md-sys-color-outline-variant': hsl(h, 16, 80),
        '--md-sys-color-error': '#ba1a1a',
        '--md-sys-color-error-container': '#ffdad6',
        '--md-sys-color-on-error-container': '#410002'
      };

  for (const [k, v] of Object.entries(tokens)) {
    root.style.setProperty(k, v);
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', hslToHex(h, Math.min(60, s), isDark ? 15 : 93));
  }

  return activeSeed;
}
