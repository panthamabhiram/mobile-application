export function makeCoverSvg(
  title: string,
  subtitle: string,
  c1: string,
  c2: string,
  accent: string,
  variant: 'vinyl' | 'wave' | 'grid' | 'orb' | 'prism' = 'orb'
): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const safeTitle = esc(title.slice(0, 18));
  const safeSub = esc(subtitle.slice(0, 22));

  let shape = '';
  if (variant === 'vinyl') {
    shape = `
      <circle cx="150" cy="150" r="110" fill="rgba(0,0,0,0.38)" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/>
      <circle cx="150" cy="150" r="78" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1.5"/>
      <circle cx="150" cy="150" r="44" fill="${accent}" fill-opacity="0.85"/>
      <circle cx="150" cy="150" r="12" fill="#121212"/>
    `;
  } else if (variant === 'wave') {
    shape = `
      <path d="M0 190 Q75 130 150 185 T300 165 L300 300 L0 300 Z" fill="${accent}" fill-opacity="0.35"/>
      <path d="M0 220 Q85 160 175 210 T300 195 L300 300 L0 300 Z" fill="rgba(255,255,255,0.14)"/>
      <circle cx="220" cy="84" r="42" fill="${accent}" fill-opacity="0.7"/>
    `;
  } else if (variant === 'grid') {
    shape = `
      <rect x="36" y="36" width="104" height="104" rx="14" fill="rgba(255,255,255,0.14)"/>
      <rect x="160" y="36" width="104" height="104" rx="52" fill="${accent}" fill-opacity="0.65"/>
      <rect x="36" y="160" width="104" height="104" rx="52" fill="${accent}" fill-opacity="0.4"/>
      <rect x="160" y="160" width="104" height="104" rx="14" fill="rgba(0,0,0,0.3)"/>
    `;
  } else if (variant === 'prism') {
    shape = `
      <polygon points="150,34 266,236 34,236" fill="none" stroke="rgba(255,255,255,0.65)" stroke-width="4"/>
      <polygon points="150,74 232,216 68,216" fill="${accent}" fill-opacity="0.42"/>
      <line x1="20" y1="170" x2="280" y2="120" stroke="${accent}" stroke-width="5" stroke-opacity="0.8"/>
    `;
  } else {
    shape = `
      <circle cx="215" cy="85" r="88" fill="${accent}" fill-opacity="0.55"/>
      <circle cx="85" cy="215" r="96" fill="rgba(255,255,255,0.12)"/>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
    </defs>
    <rect width="300" height="300" fill="url(#g)"/>
    ${shape}
    <rect x="0" y="210" width="300" height="90" fill="rgba(0,0,0,0.42)"/>
    <text x="20" y="248" fill="#ffffff" font-family="Arial, sans-serif" font-size="22" font-weight="800">${safeTitle}</text>
    <text x="20" y="274" fill="rgba(255,255,255,0.8)" font-family="Arial, sans-serif" font-size="13" font-weight="600">${safeSub}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatCompactNumber(num: number): string {
  return new Intl.NumberFormat('en-US').format(num);
}

export function formatTotalDuration(totalMs: number): string {
  const totalMins = Math.floor(totalMs / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours > 0) return `${hours} hr ${mins} min`;
  return `${mins} min`;
}
