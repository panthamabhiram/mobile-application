const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const SCREENSHOTS_DIR = path.join(__dirname, 'screenshots');
const DEEP_OUTPUT_FILE = path.join(__dirname, 'deep-design-data.json');

async function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function dismissCookieBanner(page) {
  try {
    const closeBtn = await page.$('#onetrust-close-btn-container button, .onetrust-close-btn-handler, #onetrust-accept-btn-handler');
    if (closeBtn) {
      await closeBtn.click();
      await sleep(600);
      return true;
    }
  } catch (e) {}
  return false;
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    defaultViewport: { width: 1440, height: 900 },
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(30000);

  const deepData = {};

  try {
    await page.goto('https://open.spotify.com', { waitUntil: 'networkidle2' });
    await sleep(3000);
    await dismissCookieBanner(page);
    await sleep(500);

    // 1. Clean home screenshot without cookie banner
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '01b-home-clean.png') });

    // 2. Extract ALL CSS custom properties, @font-face, @media queries, @keyframes, encore tokens, layout grid
    deepData.cssAnalysis = await page.evaluate(() => {
      const cssVarsBySelector = {};
      const fontFaces = [];
      const mediaQueries = new Set();
      const keyframes = [];
      const transitionRules = [];
      const focusRules = [];
      const hoverRules = [];
      const disabledRules = [];
      const skeletonRules = [];
      const encoreSelectors = [];

      function processRule(rule, mediaPrefix = '') {
        if (rule.type === CSSRule.FONT_FACE_RULE) {
          fontFaces.push({
            fontFamily: rule.style.getPropertyValue('font-family'),
            fontWeight: rule.style.getPropertyValue('font-weight'),
            fontStyle: rule.style.getPropertyValue('font-style'),
            fontDisplay: rule.style.getPropertyValue('font-display'),
            src: rule.style.getPropertyValue('src')?.substring(0, 180),
          });
        } else if (rule.type === CSSRule.KEYFRAMES_RULE) {
          keyframes.push({
            name: rule.name,
            cssText: rule.cssText?.substring(0, 600),
          });
        } else if (rule.type === CSSRule.MEDIA_RULE) {
          mediaQueries.add(rule.conditionText || rule.media?.mediaText);
          for (const subRule of rule.cssRules) {
            processRule(subRule, rule.conditionText || '');
          }
        } else if (rule.type === CSSRule.STYLE_RULE) {
          const sel = rule.selectorText || '';
          // Collect CSS vars
          for (let i = 0; i < rule.style.length; i++) {
            const prop = rule.style[i];
            if (prop.startsWith('--')) {
              const key = mediaPrefix ? `@media(${mediaPrefix}) ${sel}` : sel;
              if (!cssVarsBySelector[key]) cssVarsBySelector[key] = {};
              cssVarsBySelector[key][prop] = rule.style.getPropertyValue(prop).trim();
            }
          }
          const cssText = rule.cssText || '';
          if (sel.includes('encore') && encoreSelectors.length < 80) {
            encoreSelectors.push(sel.substring(0, 150));
          }
          if ((cssText.includes('transition') || cssText.includes('animation')) && transitionRules.length < 80) {
            transitionRules.push({
              selector: sel.substring(0, 150),
              transition: rule.style.transition || '',
              animation: rule.style.animation || '',
            });
          }
          if (sel.includes(':focus') && focusRules.length < 60) {
            focusRules.push(cssText.substring(0, 350));
          }
          if (sel.includes(':hover') && hoverRules.length < 80) {
            hoverRules.push(cssText.substring(0, 350));
          }
          if ((sel.includes('disabled') || sel.includes('aria-disabled')) && disabledRules.length < 50) {
            disabledRules.push(cssText.substring(0, 350));
          }
          if ((sel.toLowerCase().includes('skeleton') || sel.toLowerCase().includes('shimmer') || sel.toLowerCase().includes('loading')) && skeletonRules.length < 40) {
            skeletonRules.push(cssText.substring(0, 350));
          }
        }
      }

      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            processRule(rule);
          }
        } catch (e) {}
      }

      // Also get computed encore vars on #main, body, .Root__top-container, [data-encore-id]
      const computedVars = {};
      const targets = [
        { name: 'html', el: document.documentElement },
        { name: 'body', el: document.body },
        { name: '#main', el: document.querySelector('#main') },
        { name: '.encore-dark-theme', el: document.querySelector('.encore-dark-theme') },
        { name: '.Root__top-container', el: document.querySelector('.Root__top-container, [class*="top-container"]') },
      ];
      for (const t of targets) {
        if (!t.el) continue;
        const cs = getComputedStyle(t.el);
        const found = {};
        // Check all declared custom props across stylesheets
        const allPropNames = new Set();
        for (const obj of Object.values(cssVarsBySelector)) {
          Object.keys(obj).forEach(k => allPropNames.add(k));
        }
        for (const p of allPropNames) {
          const v = cs.getPropertyValue(p).trim();
          if (v) found[p] = v;
        }
        computedVars[t.name] = {
          className: t.el.className?.substring?.(0, 200),
          varCount: Object.keys(found).length,
          vars: found,
        };
      }

      return {
        fontFaces,
        mediaQueries: [...mediaQueries],
        keyframes,
        cssVarsBySelector,
        computedVars,
        transitionRules,
        focusRules,
        hoverRules,
        disabledRules,
        skeletonRules,
      };
    });

    // 3. Detailed DOM & Geometry of App Shell (Root container, Top Bar, Left Sidebar, Main View, Right Sidebar, Bottom Banner / Now Playing Bar)
    deepData.shellGeometry = await page.evaluate(() => {
      function inspectEl(el, depth = 0, maxDepth = 4) {
        if (!el || el.nodeType !== 1) return null;
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const info = {
          tag: el.tagName.toLowerCase(),
          id: el.id || undefined,
          testId: el.getAttribute('data-testid') || undefined,
          encoreId: el.getAttribute('data-encore-id') || undefined,
          role: el.getAttribute('role') || undefined,
          ariaLabel: el.getAttribute('aria-label') || undefined,
          className: (typeof el.className === 'string' ? el.className : '')?.substring(0, 120) || undefined,
          rect: {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            w: Math.round(rect.width),
            h: Math.round(rect.height),
          },
          styles: {
            display: cs.display,
            position: cs.position !== 'static' ? cs.position : undefined,
            gridTemplateAreas: cs.gridTemplateAreas !== 'none' ? cs.gridTemplateAreas : undefined,
            gridTemplateColumns: cs.gridTemplateColumns !== 'none' ? cs.gridTemplateColumns : undefined,
            gridTemplateRows: cs.gridTemplateRows !== 'none' ? cs.gridTemplateRows : undefined,
            gridArea: cs.gridArea !== 'auto' ? cs.gridArea : undefined,
            flexDirection: cs.display.includes('flex') ? cs.flexDirection : undefined,
            gap: cs.gap !== 'normal' ? cs.gap : undefined,
            padding: cs.padding !== '0px' ? cs.padding : undefined,
            margin: cs.margin !== '0px' ? cs.margin : undefined,
            bg: cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : undefined,
            radius: cs.borderRadius !== '0px' ? cs.borderRadius : undefined,
            zIndex: cs.zIndex !== 'auto' ? cs.zIndex : undefined,
          },
        };
        if (depth < maxDepth && el.children.length > 0 && el.children.length <= 15) {
          info.children = [];
          for (const ch of el.children) {
            const c = inspectEl(ch, depth + 1, maxDepth);
            if (c && (c.rect.w > 0 || c.rect.h > 0 || c.testId || c.role)) {
              info.children.push(c);
            }
          }
        } else if (el.children.length > 0) {
          info.childCount = el.children.length;
        }
        return info;
      }

      const mainRoot = document.querySelector('#main > div');
      return inspectEl(mainRoot, 0, 5);
    });

    // 4. Inspect specific UI components on Home page in detail
    deepData.homeComponents = await page.evaluate(() => {
      const getInfo = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          tag: el.tagName.toLowerCase(),
          testId: el.getAttribute('data-testid'),
          encoreId: el.getAttribute('data-encore-id'),
          role: el.getAttribute('role'),
          ariaLabel: el.getAttribute('aria-label'),
          text: el.textContent?.trim()?.substring(0, 60),
          className: (typeof el.className === 'string' ? el.className : '')?.substring(0, 120),
          rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
          bg: cs.backgroundColor,
          color: cs.color,
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
          fontFamily: cs.fontFamily,
          lineHeight: cs.lineHeight,
          padding: cs.padding,
          margin: cs.margin,
          gap: cs.gap,
          borderRadius: cs.borderRadius,
          border: cs.border,
          boxShadow: cs.boxShadow,
          transition: cs.transition,
          transform: cs.transform,
          cursor: cs.cursor,
        };
      };

      const pick = (sel) => getInfo(document.querySelector(sel));
      const pickAll = (sel, limit = 10) => [...document.querySelectorAll(sel)].slice(0, limit).map(getInfo);

      return {
        globalNav: pick('[data-testid="global-nav-bar"]'),
        homeBtn: pick('[data-testid="home-button"]'),
        searchInput: pick('[data-testid="search-input"]'),
        browseBtn: pick('[data-testid="browse-button"]'),
        signupBtn: pick('[data-testid="signup-button"]'),
        loginBtn: pick('[data-testid="login-button"]'),
        leftSidebar: pick('#Desktop_LeftSidebar_Id, [aria-label*="Main"], nav'),
        createPlaylistBtn: pick('[aria-label*="Create playlist"], button:has(svg)'),
        encoreButtons: pickAll('[data-encore-id="buttonPrimary"], [data-encore-id="buttonSecondary"], [data-encore-id="buttonTertiary"]', 15),
        cards: pickAll('[data-testid="card"], [data-encore-id="card"], .Card', 10),
        cardImages: pickAll('[data-testid="card-image"], [data-testid="card"] img', 8),
        playButtons: pickAll('[data-testid="play-button"]', 6),
        shelfHeaders: pickAll('section h2, [data-testid="shelf-header"] h2', 6),
        nowPlayingBar: pick('[data-testid="now-playing-bar"]'),
        signupBanner: pick('[data-testid="signup-bar"], aside'),
        rightSidebarToggle: pick('[aria-label*="Now Playing"], button[aria-label*="sidebar"], button[aria-label*="panel"]'),
        allTestIds: [...new Set([...document.querySelectorAll('[data-testid]')].map(e => e.getAttribute('data-testid')))],
        allEncoreIds: [...new Set([...document.querySelectorAll('[data-encore-id]')].map(e => e.getAttribute('data-encore-id')))],
      };
    });

    // 5. Hover over first card & capture screenshot + hover computed styles
    const firstCard = await page.$('[data-testid="card"], [class*="CardButton"], section [role="group"] > div');
    if (firstCard) {
      const box = await firstCard.boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await sleep(500);
        await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '08-card-hover.png') });
        deepData.cardHoverStyles = await page.evaluate(() => {
          const card = document.querySelector('[data-testid="card"], section [role="group"] > div');
          const playBtn = card?.querySelector('[data-testid="play-button"], button');
          return {
            cardBg: card ? getComputedStyle(card).backgroundColor : null,
            playBtnOpacity: playBtn ? getComputedStyle(playBtn).opacity : null,
            playBtnTransform: playBtn ? getComputedStyle(playBtn).transform : null,
            playBtnBg: playBtn ? getComputedStyle(playBtn).backgroundColor : null,
            playBtnRect: playBtn ? (() => { const r = playBtn.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
          };
        });
      }
    }

    // 6. Click right-side `<` chevron if present
    const rightToggle = await page.$('button[aria-label*="Now Playing"], button[aria-label*="What"], aside ~ button, [class*="chevron"]');
    // Let's find the chevron button on the right edge via coordinates or aria
    const rightEdgeBtns = await page.evaluate(() => {
      return [...document.querySelectorAll('button')].filter(b => {
        const r = b.getBoundingClientRect();
        return r.x > 1350 && r.y > 200 && r.y < 700;
      }).map(b => {
        const r = b.getBoundingClientRect();
        return {
          ariaLabel: b.getAttribute('aria-label'),
          testId: b.getAttribute('data-testid'),
          rect: { x: r.x, y: r.y, width: r.width, height: r.height },
        };
      });
    });
    deepData.rightEdgeButtons = rightEdgeBtns;
    if (rightEdgeBtns.length > 0) {
      await page.mouse.click(rightEdgeBtns[0].rect.x + rightEdgeBtns[0].rect.width / 2, rightEdgeBtns[0].rect.y + rightEdgeBtns[0].rect.height / 2);
      await sleep(800);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '09-right-panel-open.png') });
    }

    // 7. Click "+ Create" or "Create playlist" to capture popover/tooltip/modal
    const createBtn = await page.$('[data-testid="create-playlist-button"], button[aria-label*="Create"]');
    if (createBtn) {
      await createBtn.click();
      await sleep(700);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '10-create-popover-or-modal.png') });
      deepData.createClickResult = await page.evaluate(() => {
        const popovers = [...document.querySelectorAll('[role="dialog"], [role="menu"], [data-tippy-root], .ReactModal__Content')];
        return popovers.map(p => ({
          role: p.getAttribute('role'),
          className: p.className,
          rect: (() => { const r = p.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })(),
          bg: getComputedStyle(p).backgroundColor,
          borderRadius: getComputedStyle(p).borderRadius,
          boxShadow: getComputedStyle(p).boxShadow,
          text: p.textContent?.trim()?.substring(0, 200),
        }));
      });
      await page.keyboard.press('Escape');
      await sleep(400);
    }

    // 8. Navigate to Search results (/search/taylor%20swift)
    await page.goto('https://open.spotify.com/search/taylor%20swift', { waitUntil: 'networkidle2' });
    await sleep(2500);
    await dismissCookieBanner(page);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '02b-search-results.png') });
    deepData.searchResultsComponents = await page.evaluate(() => {
      const chips = [...document.querySelectorAll('[role="checkbox"], [role="radio"], [data-encore-id="chip"], a[href*="/search/"] button, [class*="chip"]')].slice(0, 12).map(el => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          text: el.textContent?.trim(),
          role: el.getAttribute('role'),
          encoreId: el.getAttribute('data-encore-id'),
          ariaChecked: el.getAttribute('aria-checked'),
          bg: cs.backgroundColor,
          color: cs.color,
          borderRadius: cs.borderRadius,
          padding: cs.padding,
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
          h: Math.round(r.height),
        };
      });
      const testIds = [...new Set([...document.querySelectorAll('[data-testid]')].map(e => e.getAttribute('data-testid')))];
      return { chips, testIds };
    });

    // 9. Navigate to Playlist view without cookie banner, inspect tracklist, context menu, tooltips, play button click
    await page.goto('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', { waitUntil: 'networkidle2' });
    await sleep(2500);
    await dismissCookieBanner(page);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '03b-playlist-clean.png') });

    deepData.playlistDetails = await page.evaluate(() => {
      const tracklist = document.querySelector('[data-testid="playlist-tracklist"], [role="grid"]');
      const rows = [...document.querySelectorAll('[data-testid="tracklist-row"]')].slice(0, 5);
      const header = document.querySelector('[data-testid="playlist-page"] > div:first-child, main section > div:first-child');
      const actionBar = document.querySelector('[data-testid="action-bar-row"]');
      const h1 = document.querySelector('h1');
      return {
        h1: h1 ? {
          text: h1.textContent?.trim(),
          fontSize: getComputedStyle(h1).fontSize,
          fontWeight: getComputedStyle(h1).fontWeight,
          fontFamily: getComputedStyle(h1).fontFamily,
          lineHeight: getComputedStyle(h1).lineHeight,
          letterSpacing: getComputedStyle(h1).letterSpacing,
        } : null,
        headerBg: header ? getComputedStyle(header).backgroundImage : null,
        headerRect: header ? (() => { const r = header.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
        actionBarButtons: actionBar ? [...actionBar.querySelectorAll('button')].map(b => ({
          testId: b.getAttribute('data-testid'),
          ariaLabel: b.getAttribute('aria-label'),
          text: b.textContent?.trim(),
          w: Math.round(b.getBoundingClientRect().width),
          h: Math.round(b.getBoundingClientRect().height),
          bg: getComputedStyle(b).backgroundColor,
          color: getComputedStyle(b).color,
          borderRadius: getComputedStyle(b).borderRadius,
        })) : [],
        tracklistRole: tracklist?.getAttribute('role'),
        tracklistAriaRowCount: tracklist?.getAttribute('aria-rowcount'),
        tracklistGridCols: rows[0] ? getComputedStyle(rows[0]).gridTemplateColumns : null,
        tracklistRowHeight: rows[0] ? rows[0].getBoundingClientRect().height : null,
        tracklistRowPadding: rows[0] ? getComputedStyle(rows[0]).padding : null,
        tracklistRowGap: rows[0] ? getComputedStyle(rows[0]).gap : null,
        explicitBadge: (() => {
          const badge = document.querySelector('[aria-label="Explicit"], [data-testid="explicit-badge"], span[title="Explicit"]');
          if (!badge) return null;
          const cs = getComputedStyle(badge);
          return {
            text: badge.textContent,
            bg: cs.backgroundColor,
            color: cs.color,
            fontSize: cs.fontSize,
            borderRadius: cs.borderRadius,
            w: badge.getBoundingClientRect().width,
            h: badge.getBoundingClientRect().height,
          };
        })(),
      };
    });

    // Click "..." more button in playlist action bar to capture Context Menu!
    const moreBtn = await page.$('[data-testid="more-button"]');
    if (moreBtn) {
      await moreBtn.click();
      await sleep(700);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '11-context-menu.png') });
      deepData.contextMenu = await page.evaluate(() => {
        const menu = document.querySelector('#context-menu, [role="menu"]');
        if (!menu) return null;
        const cs = getComputedStyle(menu);
        const items = [...menu.querySelectorAll('[role="menuitem"], button, a')].map(i => ({
          text: i.textContent?.trim(),
          role: i.getAttribute('role'),
          h: Math.round(i.getBoundingClientRect().height),
          padding: getComputedStyle(i).padding,
          fontSize: getComputedStyle(i).fontSize,
          color: getComputedStyle(i).color,
        }));
        return {
          rect: (() => { const r = menu.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })(),
          bg: cs.backgroundColor,
          borderRadius: cs.borderRadius,
          boxShadow: cs.boxShadow,
          padding: cs.padding,
          items,
        };
      });
      await page.keyboard.press('Escape');
      await sleep(400);
    }

    // Click Play button on playlist to see login/preview modal
    const playBtn = await page.$('[data-testid="action-bar-row"] [data-testid="play-button"]');
    if (playBtn) {
      await playBtn.click();
      await sleep(900);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '12-play-modal.png') });
      deepData.playModal = await page.evaluate(() => {
        const modal = document.querySelector('[role="dialog"], .ReactModal__Content');
        if (!modal) return null;
        const cs = getComputedStyle(modal);
        return {
          role: modal.getAttribute('role'),
          ariaLabel: modal.getAttribute('aria-label'),
          rect: (() => { const r = modal.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })(),
          bg: cs.backgroundColor,
          borderRadius: cs.borderRadius,
          boxShadow: cs.boxShadow,
          padding: cs.padding,
          text: modal.textContent?.trim()?.substring(0, 300),
        };
      });
    }

    // 10. Clean Album, Artist, and Now Playing Bar CSS rules inspection
    await page.goto('https://open.spotify.com/artist/06HL4z0CvFAxyc27GXpf02', { waitUntil: 'networkidle2' });
    await sleep(2000);
    await dismissCookieBanner(page);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '05b-artist-clean.png') });

    // 11. Extract SVG icon inventory & Now-Playing-Bar CSS rules directly from stylesheets
    deepData.iconAndPlayerCSS = await page.evaluate(() => {
      const svgs = [...document.querySelectorAll('svg')].map(s => ({
        ariaHidden: s.getAttribute('aria-hidden'),
        ariaLabel: s.getAttribute('aria-label'),
        viewBox: s.getAttribute('viewBox'),
        w: Math.round(s.getBoundingClientRect().width),
        h: Math.round(s.getBoundingClientRect().height),
        pathsCount: s.querySelectorAll('path, circle, rect, polygon').length,
        hasUse: !!s.querySelector('use'),
        dataEncoreId: s.getAttribute('data-encore-id'),
        parentAriaLabel: s.parentElement?.getAttribute('aria-label'),
        parentTestId: s.parentElement?.getAttribute('data-testid'),
      }));

      // Extract rules from dwp-now-playing-bar stylesheet
      const npbRules = [];
      for (const sheet of document.styleSheets) {
        if (sheet.href && sheet.href.includes('now-playing-bar')) {
          try {
            for (const rule of sheet.cssRules) {
              npbRules.push(rule.cssText?.substring(0, 350));
            }
          } catch (e) {}
        }
      }

      // Extract web-player layout grid rules
      const layoutRules = [];
      for (const sheet of document.styleSheets) {
        if (sheet.href && sheet.href.includes('web-player.')) {
          try {
            for (const rule of sheet.cssRules) {
              const t = rule.cssText || '';
              if (t.includes('grid-template-areas') || t.includes('now-playing') || t.includes('left-sidebar') || t.includes('main-view') || t.includes('global-nav')) {
                layoutRules.push(t.substring(0, 400));
              }
            }
          } catch (e) {}
        }
      }

      return {
        svgs: svgs.slice(0, 50),
        npbRuleCount: npbRules.length,
        npbRules: npbRules.slice(0, 60),
        layoutRules: layoutRules.slice(0, 60),
      };
    });

    // 12. Check keyboard navigation (Tab order & focus-visible outline)
    await page.goto('https://open.spotify.com', { waitUntil: 'networkidle2' });
    await sleep(2000);
    await dismissCookieBanner(page);
    const tabSequence = [];
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      await sleep(100);
      const focused = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return null;
        const cs = getComputedStyle(el);
        return {
          tag: el.tagName.toLowerCase(),
          testId: el.getAttribute('data-testid'),
          ariaLabel: el.getAttribute('aria-label'),
          text: el.textContent?.trim()?.substring(0, 40),
          href: el.getAttribute('href'),
          outline: cs.outline,
          boxShadow: cs.boxShadow,
        };
      });
      tabSequence.push(focused);
    }
    deepData.tabSequence = tabSequence;

    fs.writeFileSync(DEEP_OUTPUT_FILE, JSON.stringify(deepData, null, 2));
    console.log('Deep extraction complete!');
  } catch (err) {
    console.error('Error in deep extraction:', err);
    fs.writeFileSync(DEEP_OUTPUT_FILE, JSON.stringify(deepData, null, 2));
  } finally {
    await browser.close();
  }
})();
