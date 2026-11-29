const fs = require('fs');
const path = require('path');

const designData = require('./design-data.json');
const sheetUrls = designData.stylesheets.map(s => s.href).filter(Boolean);

(async () => {
  const analysis = {
    urls: sheetUrls,
    encoreThemes: {},
    encoreTextClasses: {},
    fontFaces: [],
    keyframes: [],
    mediaQueries: {},
    nowPlayingBarCSS: [],
    layoutGridCSS: [],
    cardCSS: [],
    buttonCSS: [],
    tooltipCSS: [],
    skeletonCSS: [],
    sliderProgressCSS: [],
    chipCSS: [],
    contextMenuCSS: [],
    modalCSS: [],
    focusVisibleCSS: [],
  };

  for (const url of sheetUrls) {
    console.log('Fetching', url);
    const res = await fetch(url);
    const css = await res.text();
    const name = url.split('/').pop();

    // Extract @font-face
    const ffMatches = css.match(/@font-face\s*\{[^}]+\}/g) || [];
    for (const ff of ffMatches) {
      analysis.fontFaces.push({ file: name, rule: ff });
    }

    // Extract @keyframes
    const kfMatches = css.match(/@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g) || [];
    for (const kf of kfMatches) {
      analysis.keyframes.push({ file: name, rule: kf });
    }

    // Extract Encore theme / root CSS variable blocks
    const varBlockMatches = css.match(/[^{}]*\{[^}]*--[a-zA-Z0-9-]+:[^}]+\}/g) || [];
    for (const block of varBlockMatches) {
      const idx = block.indexOf('{');
      const sel = block.slice(0, idx).trim();
      const body = block.slice(idx + 1, -1);
      // Extract only custom property declarations
      const props = {};
      const propRe = /(--[a-zA-Z0-9-_]+)\s*:\s*([^;}{]+)/g;
      let m;
      while ((m = propRe.exec(body)) !== null) {
        props[m[1]] = m[2].trim();
      }
      if (Object.keys(props).length >= 3 || sel.includes('encore-dark') || sel.includes(':root') || sel.includes('Root__top-container')) {
        analysis.encoreThemes[`${name} :: ${sel.slice(0, 120)}`] = props;
      }
    }

    // Extract encore-text-* classes
    const textClsMatches = css.match(/\.encore-text-[\w-]+\s*\{[^}]+\}/g) || [];
    for (const tc of textClsMatches) {
      const m = tc.match(/\.(encore-text-[\w-]+)\s*\{([^}]+)\}/);
      if (m) analysis.encoreTextClasses[m[1]] = m[2].trim();
    }

    // Extract @media queries summary
    const mqMatches = css.match(/@media\s*\([^)]+\)/g) || [];
    for (const mq of mqMatches) {
      analysis.mediaQueries[mq] = (analysis.mediaQueries[mq] || 0) + 1;
    }

    // Specific stylesheet dumps
    if (name.includes('now-playing-bar')) {
      analysis.nowPlayingBarCSS.push({ file: name, css: css.slice(0, 25000) });
    }
    if (name.includes('web-player')) {
      // Search for grid-template-areas, Root__, skeleton, progress, slider, tooltip, encore-button, card
      const rules = css.split('}');
      for (const r of rules) {
        const rule = r + '}';
        if (rule.includes('grid-template-areas') || rule.includes('Root__') || rule.includes('main-view-container')) {
          analysis.layoutGridCSS.push(rule.slice(0, 600));
        }
        if (/skeleton|shimmer|pulse/i.test(rule)) {
          analysis.skeletonCSS.push(rule.slice(0, 500));
        }
        if (/progress-bar|playback-bar|volume-bar|range-slider|slider/i.test(rule)) {
          analysis.sliderProgressCSS.push(rule.slice(0, 500));
        }
        if (/tooltip|tippy/i.test(rule)) {
          analysis.tooltipCSS.push(rule.slice(0, 500));
        }
        if (/:focus-visible/.test(rule)) {
          analysis.focusVisibleCSS.push(rule.slice(0, 400));
        }
        if (/encore-.*button|Button-sc|button-primary|button-secondary|button-tertiary/i.test(rule) && analysis.buttonCSS.length < 80) {
          analysis.buttonCSS.push(rule.slice(0, 500));
        }
        if (/card/i.test(rule) && analysis.cardCSS.length < 80) {
          analysis.cardCSS.push(rule.slice(0, 500));
        }
      }
    }
    if (name.includes('home-chips-row')) {
      analysis.chipCSS.push({ file: name, css: css.slice(0, 12000) });
    }
    if (name.includes('root-dialogs')) {
      analysis.modalCSS.push({ file: name, css: css.slice(0, 15000) });
    }
  }

  fs.writeFileSync('css-analysis.json', JSON.stringify(analysis, null, 2));
  console.log('CSS analysis saved! Summary:');
  console.log('fontFaces:', analysis.fontFaces.length);
  console.log('keyframes:', analysis.keyframes.length);
  console.log('encoreThemes blocks:', Object.keys(analysis.encoreThemes).length);
  console.log('encoreTextClasses:', Object.keys(analysis.encoreTextClasses).length);
  console.log('mediaQueries:', Object.keys(analysis.mediaQueries).length);
  console.log('skeletonCSS:', analysis.skeletonCSS.length);
  console.log('sliderProgressCSS:', analysis.sliderProgressCSS.length);
  console.log('focusVisibleCSS:', analysis.focusVisibleCSS.length);
})();
