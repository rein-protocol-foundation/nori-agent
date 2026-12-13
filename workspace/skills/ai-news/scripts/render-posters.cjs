// stdin: one selected bilingual item. argv[2]: private staging directory.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

// Use the browser installed alongside the pinned skill unless the operator supplied a cache.
process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const skillRequire = createRequire(path.resolve(__dirname, '../../xiaohongshu-note/package.json'));
const { render } = skillRequire('./scripts/render.js');

async function prepareSlide(page) {
  const slide = page.locator('.slide.active');
  const metrics = await slide.evaluate(async element => {
    await document.fonts.ready;
    const fields = [...element.querySelectorAll('[data-text]')];
    const bounds = element.getBoundingClientRect();
    for (let percent = 100; percent >= 55; percent -= 3) {
      element.style.setProperty('--unit', percent / 100 + 'px');
      const rects = fields.flatMap(field => {
        const range = document.createRange();
        range.selectNodeContents(field);
        return [...range.getClientRects()];
      });
      if (rects.every(r => r.width > 0 && r.height > 0 &&
          r.left >= bounds.left + 48 && r.right <= bounds.right - 48 &&
          r.top >= bounds.top + 32 && r.bottom <= bounds.bottom - 32)) {
        return { language: element.lang, scale: percent, textLines: rects.length,
          bottom: Math.ceil(Math.max(...rects.map(r => r.bottom))) };
      }
    }
    throw new Error('poster text exceeds safe margins at the minimum font size');
  });

  if (metrics.language === 'zh-CN') {
    // Ask Chromium which font actually drew every distinct Han character in this slide.
    await slide.evaluate(element => {
      const probe = document.createElement('span');
      probe.id = 'han-probe';
      probe.style.cssText = 'position:absolute;opacity:0;pointer-events:none';
      probe.textContent = [...new Set(element.textContent.match(/\p{Script=Han}/gu))].join('');
      element.append(probe);
    });
    const session = await page.context().newCDPSession(page);
    try {
      await session.send('DOM.enable');
      await session.send('CSS.enable');
      const { root } = await session.send('DOM.getDocument');
      const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#han-probe' });
      const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
      if (!fonts.length || fonts.some(font => !font.isCustomFont || !font.familyName.includes('Noto Sans SC'))) {
        throw new Error('a Chinese character is missing from the bundled Noto Sans SC font');
      }
      metrics.hanGlyphs = fonts.reduce((sum, font) => sum + font.glyphCount, 0);
      await page.locator('#han-probe').evaluate(node => node.remove());
    } finally {
      await session.detach();
    }
  }
  console.log(JSON.stringify(metrics));
}

async function main() {
  const item = JSON.parse(fs.readFileSync(0, 'utf8'));
  const directory = process.argv[2];
  const template = fs.readFileSync(path.join(__dirname, '../assets/poster.html'), 'utf8');
  const [documentStart, slide, documentEnd] = template.split('<!-- SLIDE -->');
  const fontCss = skillRequire.resolve('@fontsource-variable/noto-sans-sc/index.css');
  // Inline local fonts so file:// screenshots also work without network or host CJK fonts.
  const fonts = fs.readFileSync(fontCss, 'utf8').replace(/url\(([^)]+)\)/g, (_, file) => {
    const bytes = fs.readFileSync(path.resolve(path.dirname(fontCss), file));
    return 'url(data:font/woff2;base64,' + bytes.toString('base64') + ')';
  });
  const slides = ['zh', 'en'].map(language => {
    const zh = language === 'zh';
    const fields = { ...item[language], lang: zh ? 'zh-CN' : 'en', date: item.date,
      edition: zh ? 'AI 日报' : 'AI Daily', opinion: zh ? 'Nori 点评' : 'Nori’s take',
      sourceLabel: zh ? '来源' : 'Source', source: item.source, url: item.url };
    return slide.replace(/\{\{(\w+)\}\}/g, (_, key) => fields[key]
      .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'));
  });
  const htmlFile = path.join(directory, 'slides.html');
  fs.writeFileSync(htmlFile, documentStart.replace('/* FONTS */', () => fonts) + slides.join('') + documentEnd);
  await render({ htmlFile, themeArg: 'matcha', prepareSlide });
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
