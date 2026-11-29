const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const SCREENSHOTS_DIR = path.join(__dirname, 'screenshots');

async function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function dismissCookieBanner(page) {
  try {
    const closeBtn = await page.$('#onetrust-close-btn-container button, .onetrust-close-btn-handler, #onetrust-accept-btn-handler');
    if (closeBtn) {
      await closeBtn.click();
      await sleep(600);
    }
  } catch (e) {}
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    defaultViewport: { width: 1440, height: 900 },
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-web-security'],
  });

  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(30000);
  const out = {};

  try {
    await page.goto('https://open.spotify.com', { waitUntil: 'networkidle2' });
    await sleep(3000);
    await dismissCookieBanner(page);

    // 1. Extract inline <style> tags (Encore e-101111-* components)
    out.inlineStyles = await page.evaluate(() => {
      const styles = [];
      document.querySelectorAll('style').forEach((st, idx) => {
        const text = st.textContent || '';
        if (text.length > 100) {
          styles.push({
            index: idx,
            id: st.id || null,
            dataAttrs: [...st.attributes].map(a => `${a.name}=${a.value}`),
            length: text.length,
            content: text,
          });
        }
      });
      return styles;
    });

    // 2. Inspect Card DOM & hover over first card properly
    out.cardStructure = await page.evaluate(() => {
      // Find cards in Trending songs
      const firstSection = document.querySelector('section[aria-label], section');
      const card = firstSection?.querySelector('[role="group"], [data-encore-id="card"], [class*="Card"]');
      const candidates = [...document.querySelectorAll('section img')].slice(0, 3).map(img => {
        let cur = img.parentElement;
        const chain = [];
        for (let i = 0; i < 6 && cur; i++) {
          const r = cur.getBoundingClientRect();
          const cs = getComputedStyle(cur);
          chain.push({
            tag: cur.tagName.toLowerCase(),
            className: typeof cur.className === 'string' ? cur.className : '',
            testId: cur.getAttribute('data-testid'),
            encoreId: cur.getAttribute('data-encore-id'),
            role: cur.getAttribute('role'),
            w: Math.round(r.width),
            h: Math.round(r.height),
            bg: cs.backgroundColor,
            radius: cs.borderRadius,
            padding: cs.padding,
            gap: cs.gap,
          });
          cur = cur.parentElement;
        }
        return chain;
      });
      return candidates;
    });

    // Hover over the first card image/title area using Puppeteer
    const firstCardImg = await page.$('section img');
    if (firstCardImg) {
      const box = await firstCardImg.boundingBox();
      if (box) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await sleep(600);
        await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '08b-card-hover-real.png') });
        out.cardHoverAfterMove = await page.evaluate(() => {
          const img = document.querySelector('section img');
          let card = img?.parentElement;
          for (let i = 0; i < 6 && card; i++) {
            if (card.getBoundingClientRect().height > 200 && card.querySelector('button[data-testid="play-button"], button[aria-label*="Play"]')) {
              break;
            }
            card = card.parentElement;
          }
          const playBtn = card?.querySelector('button[data-testid="play-button"], button[aria-label*="Play"]');
          return {
            cardClass: card?.className,
            cardBg: card ? getComputedStyle(card).backgroundColor : null,
            playBtnExists: !!playBtn,
            playBtnOpacity: playBtn ? getComputedStyle(playBtn).opacity : null,
            playBtnTransform: playBtn ? getComputedStyle(playBtn).transform : null,
            playBtnBg: playBtn ? getComputedStyle(playBtn).backgroundColor : null,
            playBtnSize: playBtn ? { w: Math.round(playBtn.getBoundingClientRect().width), h: Math.round(playBtn.getBoundingClientRect().height) } : null,
          };
        });
      }
    }

    // 3. Hover over Home button to trigger Tooltip
    const homeBtn = await page.$('[data-testid="home-button"]');
    if (homeBtn) {
      const box = await homeBtn.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await sleep(900);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '13-tooltip.png') });
      out.tooltip = await page.evaluate(() => {
        const tips = [...document.querySelectorAll('[role="tooltip"], [data-tippy-root], [id*="tippy"]')];
        return tips.map(t => {
          const cs = getComputedStyle(t);
          const r = t.getBoundingClientRect();
          return {
            id: t.id,
            role: t.getAttribute('role'),
            text: t.textContent?.trim(),
            w: Math.round(r.width),
            h: Math.round(r.height),
            bg: cs.backgroundColor,
            color: cs.color,
            fontSize: cs.fontSize,
            fontWeight: cs.fontWeight,
            padding: cs.padding,
            borderRadius: cs.borderRadius,
            boxShadow: cs.boxShadow,
            html: t.outerHTML.slice(0, 400),
          };
        });
      });
    }

    // 4. Focus Search Input & type query to inspect search dropdown / clear button
    const searchInput = await page.$('[data-testid="search-input"]');
    if (searchInput) {
      await searchInput.click();
      await searchInput.type('taylor', { delay: 40 });
      await sleep(900);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '14-search-focused-typing.png') });
      out.searchFocused = await page.evaluate(() => {
        const inp = document.querySelector('[data-testid="search-input"]');
        const cs = getComputedStyle(inp);
        const clearBtn = document.querySelector('[data-testid="clear-button"], button[aria-label*="Clear"]');
        const form = inp?.closest('form, [role="search"]');
        const formCs = form ? getComputedStyle(form) : null;
        return {
          inputBg: cs.backgroundColor,
          inputBoxShadow: cs.boxShadow,
          inputOutline: cs.outline,
          formBg: formCs?.backgroundColor,
          formBoxShadow: formCs?.boxShadow,
          formBorder: formCs?.border,
          clearBtnExists: !!clearBtn,
          clearBtnAria: clearBtn?.getAttribute('aria-label'),
        };
      });
    }

    // 5. Playlist Tracklist Row Hover & Header metrics
    await page.goto('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', { waitUntil: 'networkidle2' });
    await sleep(2500);
    await dismissCookieBanner(page);

    const firstRow = await page.$('[data-testid="tracklist-row"]');
    if (firstRow) {
      const box = await firstRow.boundingBox();
      await page.mouse.move(box.x + 120, box.y + box.height / 2);
      await sleep(500);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '15-tracklist-row-hover.png') });
      out.tracklistRowHover = await page.evaluate(() => {
        const row = document.querySelector('[data-testid="tracklist-row"]');
        const cs = getComputedStyle(row);
        const btns = [...row.querySelectorAll('button')].map(b => ({
          ariaLabel: b.getAttribute('aria-label'),
          testId: b.getAttribute('data-testid'),
          opacity: getComputedStyle(b).opacity,
          w: Math.round(b.getBoundingClientRect().width),
          h: Math.round(b.getBoundingClientRect().height),
        }));
        const img = row.querySelector('img');
        return {
          rowBg: cs.backgroundColor,
          rowBorderRadius: cs.borderRadius,
          rowHeight: Math.round(row.getBoundingClientRect().height),
          imgSize: img ? { w: Math.round(img.getBoundingClientRect().width), h: Math.round(img.getBoundingClientRect().height), radius: getComputedStyle(img).borderRadius } : null,
          buttonsOnHover: btns,
        };
      });
    }

    // 6. Inspect Playlist / Album / Artist / Genre hero typography & dimensions
    const entityPages = [
      { name: 'playlist', url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M' },
      { name: 'album', url: 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy' },
      { name: 'artist', url: 'https://open.spotify.com/artist/06HL4z0CvFAxyc27GXpf02' },
    ];
    out.entityPages = {};
    for (const ep of entityPages) {
      await page.goto(ep.url, { waitUntil: 'networkidle2' });
      await sleep(2000);
      out.entityPages[ep.name] = await page.evaluate(() => {
        const mainH1 = document.querySelector('main h1, [data-testid="entityTitle"] h1, span[data-testid="entityTitle"] h1');
        const h1Cs = mainH1 ? getComputedStyle(mainH1) : null;
        const coverImg = document.querySelector('main img[data-testid*="cover"], main [data-testid="playlist-image"] img, main section img');
        const coverCs = coverImg ? getComputedStyle(coverImg) : null;
        const coverRect = coverImg ? coverImg.getBoundingClientRect() : null;
        const followBtn = document.querySelector('main button[data-encore-id="buttonSecondary"]');
        const followCs = followBtn ? getComputedStyle(followBtn) : null;
        return {
          h1Text: mainH1?.textContent?.trim(),
          h1FontSize: h1Cs?.fontSize,
          h1FontWeight: h1Cs?.fontWeight,
          h1FontFamily: h1Cs?.fontFamily,
          h1LineHeight: h1Cs?.lineHeight,
          h1LetterSpacing: h1Cs?.letterSpacing,
          coverSize: coverRect ? { w: Math.round(coverRect.width), h: Math.round(coverRect.height), radius: coverCs?.borderRadius, shadow: coverCs?.boxShadow } : null,
          followBtn: followBtn ? {
            text: followBtn.textContent?.trim(),
            h: Math.round(followBtn.getBoundingClientRect().height),
            padding: followCs?.padding,
            border: followCs?.border,
            borderRadius: followCs?.borderRadius,
            fontSize: followCs?.fontSize,
            fontWeight: followCs?.fontWeight,
          } : null,
        };
      });
    }

    // 7. Check responsive layout grid at 375, 768, 1024, 1280, 1440, 1920
    out.responsiveGrid = {};
    for (const w of [375, 768, 1024, 1280, 1440, 1920]) {
      await page.setViewport({ width: w, height: 900 });
      await page.goto('https://open.spotify.com', { waitUntil: 'networkidle2' });
      await sleep(1200);
      out.responsiveGrid[w] = await page.evaluate(() => {
        const rootGrid = document.querySelector('#main > div > div');
        const cs = rootGrid ? getComputedStyle(rootGrid) : null;
        const nav = document.querySelector('#Desktop_LeftSidebar_Id, nav');
        const mainView = document.querySelector('.main-view-container');
        const searchInp = document.querySelector('[data-testid="search-input"]');
        return {
          gridTemplateAreas: cs?.gridTemplateAreas,
          gridTemplateColumns: cs?.gridTemplateColumns,
          gridTemplateRows: cs?.gridTemplateRows,
          gap: cs?.gap,
          padding: cs?.padding,
          sidebarW: nav ? Math.round(nav.getBoundingClientRect().width) : 0,
          mainW: mainView ? Math.round(mainView.getBoundingClientRect().width) : 0,
          searchInputVisible: searchInp ? searchInp.getBoundingClientRect().width > 0 : false,
        };
      });
    }

    fs.writeFileSync('components-data.json', JSON.stringify(out, null, 2));
    console.log('Components extraction complete!');
  } catch (err) {
    console.error('Error:', err);
    fs.writeFileSync('components-data.json', JSON.stringify(out, null, 2));
  } finally {
    await browser.close();
  }
})();
