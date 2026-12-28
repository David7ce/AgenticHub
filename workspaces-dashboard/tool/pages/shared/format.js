// format.js — numbers as every Workspaces page shows them.
//
// The Repos page's AI card and the IA page print the same figures, so the two
// hundred lines apart rule (short scale, exact value in the title) lives once.

/** 13.6M, 985k, 950 — the exact figure goes in a title attribute. */
function shortTokens(n) {
  const value = Number(n) || 0;
  const abs = Math.abs(value);
  const fixed = (x) => (x >= 100 ? Math.round(x).toString() : x.toFixed(1).replace(/\.0$/, ''));
  if (abs >= 1e9) return fixed(value / 1e9) + 'G';
  if (abs >= 1e6) return fixed(value / 1e6) + 'M';
  if (abs >= 1e3) return fixed(value / 1e3) + 'k';
  return String(Math.round(value));
}

/** Grouped digits in the page's language ('es' | 'en' | 'pt' | 'fr'). */
function formatNumber(value, lang) {
  return new Intl.NumberFormat({ en: 'en-US', pt: 'pt-PT', fr: 'fr-FR' }[lang] ?? 'es-ES').format(Number(value) || 0);
}

/** Copies text; resolves to whether it worked. navigator.clipboard may be missing on file://. */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(area);
  area.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { area.remove(); }
}
