const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const SCREENSHOTS_DIR = path.join(__dirname, 'screenshots');
const OUTPUT_FILE = path.join(__dirname, 'design-data.json');

async function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function extractDesignTokens(page) {
  return await page.evaluate(() => {
    const results = {};

    // 1. Extract computed styles from key elements
    const body = document.body;
    const bodyStyles = getComputedStyle(body);
    results.bodyStyles = {
      backgroundColor: bodyStyles.backgroundColor,
      color: bodyStyles.color,
      fontFamily: bodyStyles.fontFamily,
      fontSize: bodyStyles.fontSize,
      lineHeight: bodyStyles.lineHeight,
    };

    // 2. Collect all unique colors used across the page
    const allElements = document.querySelectorAll('*');
    const colors = new Set();
    const bgColors = new Set();
    const fonts = new Set();
    const fontSizes = new Set();
    const fontWeights = new Set();
    const borderRadii = new Set();
    const shadows = new Set();
    const gaps = new Set();
    const paddings = new Set();

    const sampleSize = Math.min(allElements.length, 2000);
    for (let i = 0; i < sampleSize; i++) {
      const el = allElements[i];
      const cs = getComputedStyle(el);
      if (cs.color && cs.color !== 'rgba(0, 0, 0, 0)') colors.add(cs.color);
      if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') bgColors.add(cs.backgroundColor);
      if (cs.fontFamily) fonts.add(cs.fontFamily);
      if (cs.fontSize) fontSizes.add(cs.fontSize);
      if (cs.fontWeight) fontWeights.add(cs.fontWeight);
      if (cs.borderRadius && cs.borderRadius !== '0px') borderRadii.add(cs.borderRadius);
      if (cs.boxShadow && cs.boxShadow !== 'none') shadows.add(cs.boxShadow);
      if (cs.gap && cs.gap !== 'normal') gaps.add(cs.gap);
      if (cs.padding && cs.padding !== '0px') paddings.add(cs.padding);
    }

    results.colors = [...colors];
    results.bgColors = [...bgColors];
    results.fonts = [...fonts];
    results.fontSizes = [...fontSizes].sort((a, b) => parseFloat(a) - parseFloat(b));
    results.fontWeights = [...fontWeights].sort();
    results.borderRadii = [...borderRadii];
    results.shadows = [...shadows];
    results.gaps = [...gaps];
    results.paddings = [...paddings].slice(0, 30);

    // 3. CSS Custom Properties (design tokens)
    const root = document.documentElement;
    const rootStyles = getComputedStyle(root);
    const cssVars = {};
    // Try common Spotify CSS variable patterns
    const varPatterns = [
      '--background-base', '--background-highlight', '--background-press',
      '--background-elevated-base', '--background-elevated-highlight',
      '--background-tinted-base', '--background-tinted-highlight',
      '--text-base', '--text-subdued', '--text-bright-accent',
      '--essential-base', '--essential-subdued', '--essential-bright-accent',
      '--decorative-base', '--decorative-subdued',
      '--essential-negative', '--essential-warning', '--essential-positive',
      '--essential-announcement',
      '--above-everything', '--above-nav', '--nav',
      '--spotify-color-background', '--encore-text-color-base',
      '--border-radius-sm', '--border-radius-md', '--border-radius-lg',
    ];
    for (const v of varPatterns) {
      const val = rootStyles.getPropertyValue(v).trim();
      if (val) cssVars[v] = val;
    }

    // Also get ALL css variables from stylesheets
    const allVars = {};
    try {
      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            if (rule.selectorText === ':root' || rule.selectorText === 'html' || rule.selectorText === 'body') {
              for (let i = 0; i < rule.style.length; i++) {
                const prop = rule.style[i];
                if (prop.startsWith('--')) {
                  allVars[prop] = rule.style.getPropertyValue(prop).trim();
                }
              }
            }
          }
        } catch(e) {} // CORS
      }
    } catch(e) {}

    results.cssVars = cssVars;
    results.allCssVars = allVars;

    // 4. Layout analysis
    const layoutElements = {};

    // Sidebar
    const sidebar = document.querySelector('nav, [class*="sidebar"], [data-testid*="sidebar"], aside');
    if (sidebar) {
      const scs = getComputedStyle(sidebar);
      const rect = sidebar.getBoundingClientRect();
      layoutElements.sidebar = {
        width: rect.width,
        height: rect.height,
        tagName: sidebar.tagName,
        className: sidebar.className?.substring?.(0, 200) || '',
        testId: sidebar.getAttribute('data-testid'),
        display: scs.display,
        flexDirection: scs.flexDirection,
        backgroundColor: scs.backgroundColor,
        position: scs.position,
      };
    }

    // Main content
    const main = document.querySelector('main, [class*="main-view"], [data-testid*="main"]');
    if (main) {
      const mcs = getComputedStyle(main);
      const rect = main.getBoundingClientRect();
      layoutElements.mainContent = {
        width: rect.width,
        height: rect.height,
        tagName: main.tagName,
        className: main.className?.substring?.(0, 200) || '',
        testId: main.getAttribute('data-testid'),
        display: mcs.display,
        overflow: mcs.overflow,
        backgroundColor: mcs.backgroundColor,
      };
    }

    // Now Playing Bar
    const npb = document.querySelector('[class*="now-playing"], [data-testid*="now-playing"], footer, [class*="player"]');
    if (npb) {
      const ncs = getComputedStyle(npb);
      const rect = npb.getBoundingClientRect();
      layoutElements.nowPlayingBar = {
        width: rect.width,
        height: rect.height,
        tagName: npb.tagName,
        className: npb.className?.substring?.(0, 200) || '',
        testId: npb.getAttribute('data-testid'),
        backgroundColor: ncs.backgroundColor,
        position: ncs.position,
        bottom: ncs.bottom,
      };
    }

    // Header / Top bar
    const header = document.querySelector('header, [class*="top-bar"], [data-testid*="topbar"]');
    if (header) {
      const hcs = getComputedStyle(header);
      const rect = header.getBoundingClientRect();
      layoutElements.header = {
        width: rect.width,
        height: rect.height,
        tagName: header.tagName,
        className: header.className?.substring?.(0, 200) || '',
        testId: header.getAttribute('data-testid'),
        backgroundColor: hcs.backgroundColor,
        position: hcs.position,
      };
    }

    results.layout = layoutElements;

    // 5. Component inventory - find all interactive/reusable elements
    const components = {};

    // Buttons
    const buttons = document.querySelectorAll('button');
    const btnData = [];
    buttons.forEach((btn, i) => {
      if (i < 30) {
        const bcs = getComputedStyle(btn);
        btnData.push({
          text: btn.textContent?.trim()?.substring(0, 50),
          ariaLabel: btn.getAttribute('aria-label'),
          testId: btn.getAttribute('data-testid'),
          className: btn.className?.substring?.(0, 100),
          backgroundColor: bcs.backgroundColor,
          color: bcs.color,
          borderRadius: bcs.borderRadius,
          padding: bcs.padding,
          fontSize: bcs.fontSize,
          fontWeight: bcs.fontWeight,
          width: btn.getBoundingClientRect().width,
          height: btn.getBoundingClientRect().height,
        });
      }
    });
    components.buttons = btnData;

    // Cards
    const cards = document.querySelectorAll('[class*="card"], [data-testid*="card"], [class*="Card"]');
    const cardData = [];
    cards.forEach((card, i) => {
      if (i < 15) {
        const ccs = getComputedStyle(card);
        const rect = card.getBoundingClientRect();
        cardData.push({
          className: card.className?.substring?.(0, 150),
          testId: card.getAttribute('data-testid'),
          width: rect.width,
          height: rect.height,
          backgroundColor: ccs.backgroundColor,
          borderRadius: ccs.borderRadius,
          padding: ccs.padding,
          boxShadow: ccs.boxShadow,
        });
      }
    });
    components.cards = cardData;

    // Links / Navigation items
    const links = document.querySelectorAll('a[href]');
    const linkData = [];
    links.forEach((link, i) => {
      if (i < 20) {
        const lcs = getComputedStyle(link);
        linkData.push({
          text: link.textContent?.trim()?.substring(0, 50),
          href: link.href?.substring(0, 100),
          color: lcs.color,
          textDecoration: lcs.textDecoration,
          fontWeight: lcs.fontWeight,
          fontSize: lcs.fontSize,
        });
      }
    });
    components.links = linkData;

    // Images (cover art patterns)
    const images = document.querySelectorAll('img');
    const imgData = [];
    images.forEach((img, i) => {
      if (i < 20) {
        const ics = getComputedStyle(img);
        const rect = img.getBoundingClientRect();
        imgData.push({
          src: img.src?.substring(0, 150),
          alt: img.alt,
          width: rect.width,
          height: rect.height,
          borderRadius: ics.borderRadius,
          objectFit: ics.objectFit,
        });
      }
    });
    components.images = imgData;

    results.components = components;

    // 6. SVG/Icon analysis
    const svgs = document.querySelectorAll('svg');
    const svgData = [];
    svgs.forEach((svg, i) => {
      if (i < 25) {
        const rect = svg.getBoundingClientRect();
        svgData.push({
          role: svg.getAttribute('role'),
          ariaLabel: svg.getAttribute('aria-label'),
          ariaHidden: svg.getAttribute('aria-hidden'),
          width: rect.width,
          height: rect.height,
          viewBox: svg.getAttribute('viewBox'),
          className: svg.className?.baseVal?.substring(0, 100),
          fill: svg.getAttribute('fill') || getComputedStyle(svg).fill,
        });
      }
    });
    results.icons = svgData;
    results.iconCount = svgs.length;

    // 7. Accessibility info
    const ariaRoles = new Set();
    allElements.forEach(el => {
      const role = el.getAttribute('role');
      if (role) ariaRoles.add(role);
    });
    results.ariaRoles = [...ariaRoles];

    // Check for skip links
    results.hasSkipLink = !!document.querySelector('[href="#main"], [class*="skip"]');

    // Check focus visible support
    const focusStyles = [];
    try {
      for (const sheet of document.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            if (rule.selectorText && (rule.selectorText.includes(':focus') || rule.selectorText.includes(':focus-visible'))) {
              focusStyles.push(rule.selectorText.substring(0, 100));
            }
          }
        } catch(e) {}
      }
    } catch(e) {}
    results.focusStyles = focusStyles.slice(0, 20);

    // 8. Meta / viewport
    const viewport = document.querySelector('meta[name="viewport"]');
    results.viewport = viewport?.getAttribute('content');

    // Window dimensions
    results.windowSize = { width: window.innerWidth, height: window.innerHeight };

    // Document title
    results.title = document.title;

    // Get the full HTML structure (top-level only)
    const topLevel = [];
    document.body.childNodes.forEach(child => {
      if (child.nodeType === 1) {
        topLevel.push({
          tag: child.tagName,
          id: child.id,
          className: child.className?.substring?.(0, 200),
          testId: child.getAttribute('data-testid'),
          childCount: child.children?.length,
        });
      }
    });
    results.topLevelDOM = topLevel;

    return results;
  });
}

async function extractGridInfo(page) {
  return await page.evaluate(() => {
    const gridElements = [];
    const flexElements = [];
    const allEls = document.querySelectorAll('*');
    const checked = Math.min(allEls.length, 2000);
    
    for (let i = 0; i < checked; i++) {
      const el = allEls[i];
      const cs = getComputedStyle(el);
      if (cs.display === 'grid' || cs.display === 'inline-grid') {
        const rect = el.getBoundingClientRect();
        if (rect.width > 50 && rect.height > 50) {
          gridElements.push({
            tag: el.tagName,
            className: el.className?.substring?.(0, 100),
            testId: el.getAttribute('data-testid'),
            gridTemplateColumns: cs.gridTemplateColumns?.substring(0, 200),
            gridTemplateRows: cs.gridTemplateRows?.substring(0, 200),
            gap: cs.gap,
            width: rect.width,
            height: rect.height,
          });
        }
      }
      if (cs.display === 'flex' || cs.display === 'inline-flex') {
        const rect = el.getBoundingClientRect();
        if (rect.width > 100 && rect.height > 30) {
          flexElements.push({
            tag: el.tagName,
            className: el.className?.substring?.(0, 80),
            testId: el.getAttribute('data-testid'),
            flexDirection: cs.flexDirection,
            justifyContent: cs.justifyContent,
            alignItems: cs.alignItems,
            gap: cs.gap,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          });
        }
      }
    }
    return { gridElements: gridElements.slice(0, 30), flexElements: flexElements.slice(0, 50) };
  });
}

async function extractTypography(page) {
  return await page.evaluate(() => {
    const typographyMap = {};
    const headings = document.querySelectorAll('h1, h2, h3, h4, h5, h6, [class*="Type"], [class*="text"], p, span');
    
    headings.forEach((el, i) => {
      if (i > 50) return;
      const cs = getComputedStyle(el);
      const text = el.textContent?.trim()?.substring(0, 40);
      if (!text) return;
      
      const key = `${el.tagName}_${cs.fontSize}_${cs.fontWeight}`;
      if (!typographyMap[key]) {
        typographyMap[key] = {
          tag: el.tagName,
          sampleText: text,
          className: el.className?.substring?.(0, 100),
          fontFamily: cs.fontFamily,
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
          lineHeight: cs.lineHeight,
          letterSpacing: cs.letterSpacing,
          textTransform: cs.textTransform,
          color: cs.color,
        };
      }
    });
    
    return Object.values(typographyMap);
  });
}

(async () => {
  console.log('Launching browser...');
  const browser = await puppeteer.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: 'new',
    defaultViewport: { width: 1440, height: 900 },
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-web-security'],
  });

  const page = await browser.newPage();
  page.setDefaultNavigationTimeout(30000);

  const allData = {};

  try {
    // === HOME PAGE ===
    console.log('Navigating to Spotify home...');
    await page.goto('https://open.spotify.com', { waitUntil: 'networkidle2' });
    await sleep(3000);

    console.log('Capturing home page screenshot...');
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '01-home-full.png'), fullPage: true });
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '01-home-viewport.png') });

    console.log('Extracting design tokens from home...');
    allData.home = await extractDesignTokens(page);
    allData.homeGrid = await extractGridInfo(page);
    allData.homeTypography = await extractTypography(page);

    // Get current URL (might redirect to login)
    allData.homeUrl = page.url();
    console.log('Home URL:', allData.homeUrl);

    // === SEARCH PAGE ===
    console.log('Navigating to search...');
    await page.goto('https://open.spotify.com/search', { waitUntil: 'networkidle2' });
    await sleep(2000);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '02-search.png') });
    allData.search = await extractDesignTokens(page);
    allData.searchUrl = page.url();

    // === PLAYLIST PAGE (using a known popular playlist) ===
    console.log('Navigating to playlist...');
    await page.goto('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M', { waitUntil: 'networkidle2' }); // Today's Top Hits
    await sleep(2000);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '03-playlist.png'), fullPage: true });
    allData.playlist = await extractDesignTokens(page);
    allData.playlistUrl = page.url();

    // === ALBUM PAGE ===
    console.log('Navigating to album...');
    await page.goto('https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy', { waitUntil: 'networkidle2' }); // random popular album
    await sleep(2000);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '04-album.png'), fullPage: true });
    allData.album = await extractDesignTokens(page);
    allData.albumUrl = page.url();

    // === ARTIST PAGE ===
    console.log('Navigating to artist...');
    await page.goto('https://open.spotify.com/artist/06HL4z0CvFAxyc27GXpf02', { waitUntil: 'networkidle2' }); // Taylor Swift
    await sleep(2000);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '05-artist.png'), fullPage: true });
    allData.artist = await extractDesignTokens(page);
    allData.artistTypography = await extractTypography(page);
    allData.artistUrl = page.url();

    // === GENRE PAGE ===
    console.log('Navigating to genre...');
    await page.goto('https://open.spotify.com/genre/pop', { waitUntil: 'networkidle2' });
    await sleep(2000);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '06-genre.png') });

    // === Different viewport for responsive analysis ===
    console.log('Testing responsive breakpoints...');
    const viewports = [
      { width: 768, height: 1024, name: 'tablet' },
      { width: 375, height: 812, name: 'mobile' },
      { width: 1920, height: 1080, name: 'desktop-lg' },
    ];

    for (const vp of viewports) {
      await page.setViewport({ width: vp.width, height: vp.height });
      await page.goto('https://open.spotify.com', { waitUntil: 'networkidle2' });
      await sleep(1500);
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `07-responsive-${vp.name}.png`) });
      allData[`responsive_${vp.name}`] = await extractDesignTokens(page);
    }

    // Reset viewport
    await page.setViewport({ width: 1440, height: 900 });

    // === Extract all stylesheets ===
    console.log('Extracting stylesheet data...');
    const stylesheetInfo = await page.evaluate(() => {
      const sheets = [];
      for (const sheet of document.styleSheets) {
        sheets.push({
          href: sheet.href,
          disabled: sheet.disabled,
          ruleCount: (() => { try { return sheet.cssRules?.length || 0; } catch(e) { return 'CORS blocked'; } })(),
        });
      }
      return sheets;
    });
    allData.stylesheets = stylesheetInfo;

    // === Get transition / animation CSS rules ===
    const animationData = await page.evaluate(() => {
      const animations = [];
      const transitions = [];
      try {
        for (const sheet of document.styleSheets) {
          try {
            for (const rule of sheet.cssRules) {
              const ruleText = rule.cssText || '';
              if (ruleText.includes('transition') && ruleText.length < 500) {
                transitions.push(ruleText.substring(0, 300));
              }
              if (ruleText.includes('@keyframes')) {
                animations.push(ruleText.substring(0, 500));
              }
            }
          } catch(e) {}
        }
      } catch(e) {}
      return { animations: animations.slice(0, 20), transitions: transitions.slice(0, 30) };
    });
    allData.animations = animationData;

    console.log('Writing extracted data...');
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(allData, null, 2));

    console.log('Done! Data saved to', OUTPUT_FILE);
  } catch (err) {
    console.error('Error:', err.message);
    // Save whatever we have
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(allData, null, 2));
  } finally {
    await browser.close();
  }
})();
