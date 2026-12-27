'use strict';

/*
 * End-to-end tests on a real Jellyfin 12.x server started by run.sh (see README).
 * E2E_SCENARIO = "vanilla" (Genres Section only), "ft" (+ File Transformation) or "hss" (+ File Transformation + Home
 * Screen Sections).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const jf = require('./jellyfin');

const SCENARIO = process.env.E2E_SCENARIO || 'vanilla';
const OUTPUT = process.env.E2E_OUTPUT || path.join(__dirname, '.work');
const PLUGIN_ID = 'ddd64aee-7d8e-4b63-b69f-6d0bf9fd0a2c';

let session;
let browser;

test.before(async () => {
    session = await jf.login();
    browser = await chromium.launch();
});

test.after(async () => {
    if (browser) {
        await browser.close();
    }
});

async function openHome(options) {
    const page = await browser.newPage({ viewport: (options && options.viewport) || { width: 1400, height: 900 }, locale: 'fr-FR' });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    if (options && options.layout) {
        // Display mode chosen in the settings of the web client.
        await page.addInitScript((layout) => window.localStorage.setItem('layout', layout), options.layout);
    }
    if (options && options.blockImages) {
        // Simulates images that fail to load.
        await page.route(/\/Items\/[^/]+\/Images\//, (route) => route.abort());
    }
    await page.goto(jf.BASE + '/web/');
    await page.fill('#txtManualName', jf.USER);
    await page.fill('#txtManualPassword', jf.PASSWORD);
    await page.click('.manualLoginForm button[type=submit]');
    await page.waitForSelector('#indexPage:not(.hide) .genresSectionPlugin .genresSection-card', { timeout: 30000 });
    return { page, errors };
}

/** Index of the genre row whose name input contains the value (-1 when missing). */
function rowIndex(page, name) {
    return page.evaluate((n) => Array.from(document.querySelectorAll('.gs-genre-row')).findIndex((r) => r.querySelector('.gs-genre-name').value === n), name);
}

function names(list) {
    return list.map((i) => i.Name);
}

test('the plugins expected by the scenario are loaded', async () => {
    const plugins = (await jf.listPlugins(session.token)).map((p) => p.Name);
    assert.ok(plugins.includes('Genres Section'), plugins.join(', '));
    assert.equal(plugins.includes('File Transformation'), SCENARIO !== 'vanilla', plugins.join(', '));
    assert.equal(plugins.includes('Home Screen Sections'), SCENARIO === 'hss', plugins.join(', '));
});

test('the client script is injected once in index.html', async () => {
    for (const url of ['/web/', '/web/index.html']) {
        const html = await (await fetch(jf.BASE + url, { headers: { 'Accept-Encoding': 'identity' } })).text();
        assert.equal(html.split('GenresSection/client.js').length - 1, 1, url);
        if (SCENARIO === 'hss') {
            // Home Screen Sections injects its own script through File Transformation as well.
            assert.match(html, /home-screen-sections\.js/);
        }
    }
});

test('the default configuration is pre-filled', async () => {
    const configuration = await jf.getPluginConfiguration(session.token, PLUGIN_ID);
    assert.equal(configuration.ShowSection, true);
    assert.equal(configuration.PatternSeparator, ';');
    assert.ok(configuration.Genres.length >= 10);
    assert.ok(configuration.Genres.some((g) => g.Id === 'science-fiction' && g.Pattern.includes('Sci-Fi')));
});

test('the libraries are analysed: genres are linked through their patterns', async () => {
    const section = await jf.request('GET', '/GenresSection/Section', { token: session.token });
    assert.equal(section.Enabled, true);
    const byId = Object.fromEntries(section.Genres.map((g) => [g.Id, g]));

    // Empty genres are hidden.
    assert.equal(byId.aventure, undefined);
    assert.equal(byId.animation, undefined);

    // "Horror", "Horreur" and "Épouvante-horreur" are variations of the same card.
    assert.equal(byId.horreur.MovieCount, 3);
    assert.equal(byId.horreur.SeriesCount, 1);
    // "Science Fiction", "Science-Fiction" (movies) and "Sci-Fi & Fantasy" (series).
    assert.equal(byId['science-fiction'].MovieCount, 2);
    assert.equal(byId['science-fiction'].SeriesCount, 2);
    assert.equal(byId.comedie.MovieCount, 2);
    assert.equal(byId.comedie.SeriesCount, 1);
    assert.equal(byId.guerre.SeriesCount, 1);
    for (const card of section.Genres) {
        assert.ok(card.Image && card.Image.ItemId, 'background image for ' + card.Id);
    }

    // Configured order is kept.
    const order = section.Genres.map((g) => g.Id);
    assert.ok(order.indexOf('action') < order.indexOf('horreur'));
    assert.ok(order.indexOf('horreur') < order.indexOf('western'));
});

test('the genre items separate movies and series', async () => {
    const items = await jf.request('GET', '/GenresSection/Genres/horreur/Items', { token: session.token });
    assert.deepEqual(names(items.Movies), ['Alien', 'Halloween', 'The Thing']);
    assert.ok(items.Movies.every((m) => m.Type === 'Movie'));
    assert.deepEqual(names(items.Series), ['Stranger Things']);
    assert.ok(items.Series.every((s) => s.Type === 'Series'));

    const response = await jf.request('GET', '/GenresSection/Genres/unknown/Items', { token: session.token, raw: true });
    assert.equal(response.status, 404);
    const anonymous = await fetch(jf.BASE + '/GenresSection/Section');
    assert.equal(anonymous.status, 401);
});

test('home page: the section is shown with its cards', async () => {
    const { page, errors } = await openHome();
    try {
        const titles = await page.$$eval('#indexPage:not(.hide) .genresSection-card .cardImageContainer > .cardDefaultText', (els) => els.map((e) => e.textContent));
        assert.ok(titles.includes('Horreur'));
        assert.ok(titles.includes('Science-Fiction'));
        assert.ok(!titles.includes('Aventure'));
        const image = await page.$eval('.genresSection-card[data-genre-id="horreur"] .cardImageContainer', (e) => e.style.backgroundImage);
        assert.match(image, /\/Items\/[0-9a-f]+\/Images\/(Backdrop|Thumb|Primary)/);

        if (SCENARIO === 'hss') {
            // The home page is rendered by Home Screen Sections.
            await page.waitForSelector('#hssLoadingIndicator', { state: 'attached', timeout: 15000 });
            await page.waitForSelector('#indexPage:not(.hide) .verticalSection.MyMedia', { timeout: 15000 });
        }

        // The section is placed after the first home section (default position 1), in visual order.
        const position = await page.evaluate(() => {
            const container = document.querySelector('#indexPage:not(.hide) #homeTab .sections');
            const visible = Array.from(container.children)
                .filter((el) => el.id !== 'hssLoadingIndicator' && el.childElementCount > 0 && getComputedStyle(el).display !== 'none')
                .map((el) => ({ el, top: el.getBoundingClientRect().top }))
                .sort((a, b) => a.top - b.top);
            return visible.findIndex((x) => x.el.classList.contains('genresSectionPlugin'));
        });
        assert.equal(position, 1);
        assert.equal(await page.locator('.genresSectionPlugin').count(), 1);

        // The cards have the size of the 16:9 cards of the other sections ("My media"), with the scroller and scroll
        // buttons of the web client.
        const sizes = await page.evaluate(() => {
            const size = (el) => {
                const r = el.querySelector('.cardScalable').getBoundingClientRect();
                return { width: Math.round(r.width), height: Math.round(r.height) };
            };
            const ours = document.querySelector('#indexPage:not(.hide) .genresSectionPlugin .card');
            const native = Array.from(document.querySelectorAll('#indexPage:not(.hide) #homeTab .sections .card.overflowBackdropCard'))
                .find((card) => !card.closest('.genresSectionPlugin'));
            const section = document.querySelector('#indexPage:not(.hide) .genresSectionPlugin');
            return {
                ours: size(ours),
                native: size(native),
                upgraded: section.querySelector('div[is="emby-scroller"]').classList.contains('emby-scroller'),
                buttons: section.querySelectorAll('.emby-scrollbuttons').length
            };
        });
        assert.ok(sizes.ours.width > 100, JSON.stringify(sizes));
        assert.deepEqual(sizes.ours, sizes.native);
        assert.equal(sizes.upgraded, true);
        assert.equal(sizes.buttons, 1);
        await page.screenshot({ path: path.join(OUTPUT, 'home.png') });
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
});

/** Reads, in the page, how the title written on the image of each genre card is rendered. */
function readCardTitles(page) {
    return page.evaluate(() => Array.from(document.querySelectorAll('#indexPage:not(.hide) .genresSectionPlugin .genresSection-card')).map((card) => {
        const link = card.querySelector('.cardImageContainer');
        const title = link.querySelector(':scope > .cardDefaultText');
        const style = getComputedStyle(title);
        const box = title.getBoundingClientRect();
        const image = link.getBoundingClientRect();
        // The element really drawn at the center of the title: the text is not hidden by anything.
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        const inViewport = x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight;
        const hit = inViewport ? document.elementFromPoint(x, y) : null;
        return {
            id: card.getAttribute('data-genre-id'),
            text: title.textContent,
            // Everything written in the card, as displayed: only the title.
            cardText: card.innerText.trim(),
            textBelow: card.querySelectorAll(':scope > .cardBox > .cardText').length,
            icons: card.querySelectorAll('.cardImageIcon').length,
            secondary: card.querySelectorAll('.cardText-secondary').length,
            fontSize: parseFloat(style.fontSize),
            // Size of the normal text of the page.
            baseFontSize: parseFloat(getComputedStyle(document.body).fontSize),
            fontWeight: style.fontWeight,
            color: style.color,
            textAlign: style.textAlign,
            visible: box.width > 0 && box.height > 0 && style.visibility === 'visible' && style.display !== 'none',
            inside: box.left >= image.left - 1 && box.right <= image.right + 1 && box.top >= image.top - 1 && box.bottom <= image.bottom + 1,
            centered: Math.abs((box.left + box.right) / 2 - (image.left + image.right) / 2) < 3
                && Math.abs((box.top + box.bottom) / 2 - (image.top + image.bottom) / 2) < 3,
            // Only checked for the cards in the viewport (the others are scrolled out of view).
            onTop: inViewport ? (hit === title || title.contains(hit)) : null,
            background: getComputedStyle(link).backgroundColor,
            backgroundSize: getComputedStyle(link).backgroundSize,
            hasImage: /url\(/.test(getComputedStyle(link).backgroundImage)
        };
    }));
}

function assertCardTitles(cards, expectImages) {
    assert.ok(cards.length >= 5, JSON.stringify(cards));
    assert.ok(cards.filter((card) => card.onTop === true).length >= 3, JSON.stringify(cards));
    for (const card of cards) {
        const label = JSON.stringify(card);
        assert.equal(card.cardText, card.text, label);
        assert.equal(card.textBelow, 0, label);
        assert.equal(card.icons, 0, label);
        assert.equal(card.secondary, 0, label);
        assert.ok(card.fontSize >= card.baseFontSize * 1.3, label);
        assert.ok(Number(card.fontWeight) >= 700, label);
        assert.equal(card.color, 'rgb(255, 255, 255)', label);
        assert.equal(card.textAlign, 'center', label);
        assert.ok(card.visible && card.inside && card.centered && card.onTop !== false, label);
        // Default background of the web client under the image (and alone without image).
        assert.notEqual(card.background, 'rgba(0, 0, 0, 0)', label);
        // "coveredImage coveredImage-contain" of the web client: the image is shown whole.
        assert.match(card.backgroundSize, /^contain(, contain)*$/, label);
        if (expectImages) {
            assert.ok(card.hasImage, label);
        }
    }
}

test('home page: the genre name is written in large on the image of each card, like on the "My media" cards', async () => {
    const { page, errors } = await openHome();
    try {
        await page.waitForFunction(() => document.querySelectorAll('.genresSectionPlugin .cardImageContainer').length > 0);
        const cards = await readCardTitles(page);
        assertCardTitles(cards, true);
        assert.ok(cards.some((c) => c.text === 'Policier' || c.text === 'Comédie'), JSON.stringify(cards.map((c) => c.text)));
        await page.locator('.genresSectionPlugin').screenshot({ path: path.join(OUTPUT, 'cards.png') });
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
});

test('home page: the genre name has the proportions of the library names on the "My media" cards', async () => {
    // The server draws the name of the libraries on their images (StripCollageBuilder of Jellyfin): a 960x540 image
    // under a black veil (alpha 0x78), the name in white, bold, 112 px, in the middle.
    for (const viewport of [{ width: 1400, height: 1000 }, { width: 390, height: 844 }]) {
        const { page } = await openHome({ viewport });
        try {
            const cards = await page.evaluate(() => Array.from(document.querySelectorAll('#indexPage:not(.hide) .genresSectionPlugin .genresSection-card')).map((card) => {
                const link = card.querySelector('.cardImageContainer');
                const title = link.querySelector(':scope > .cardDefaultText');
                const style = getComputedStyle(title);
                return {
                    width: link.getBoundingClientRect().width,
                    fontSize: parseFloat(style.fontSize),
                    fontWeight: style.fontWeight,
                    color: style.color,
                    veil: getComputedStyle(link).backgroundImage
                };
            }));
            assert.ok(cards.length >= 5);
            for (const card of cards) {
                const label = JSON.stringify(card);
                assert.ok(Math.abs(card.fontSize - card.width * 112 / 960) < 0.5, label);
                assert.equal(card.fontWeight, '700', label);
                assert.equal(card.color, 'rgb(255, 255, 255)', label);
                assert.match(card.veil, /^linear-gradient\(rgba\(0, 0, 0, 0\.47\), rgba\(0, 0, 0, 0\.47\)\), url\(/, label);
            }
            // Same card size as the "My media" cards, so the same text size as the names drawn on them.
            const sizes = await page.evaluate(() => {
                const width = (el) => Math.round(el.querySelector('.cardImageContainer').getBoundingClientRect().width);
                const native = Array.from(document.querySelectorAll('#indexPage:not(.hide) .card.overflowBackdropCard')).find((c) => !c.closest('.genresSectionPlugin'));
                return { native: width(native), ours: width(document.querySelector('#indexPage:not(.hide) .genresSectionPlugin .card')) };
            });
            assert.equal(sizes.ours, sizes.native);
            await page.locator('#indexPage:not(.hide) #homeTab .sections').screenshot({ path: path.join(OUTPUT, 'home-my-media-' + viewport.width + '.png') });
        } finally {
            await page.close();
        }
    }
});

test('home page: the genre name stays readable when the images fail to load', async () => {
    const { page, errors } = await openHome({ blockImages: true });
    try {
        assertCardTitles(await readCardTitles(page), false);
        await page.locator('.genresSectionPlugin').screenshot({ path: path.join(OUTPUT, 'cards-without-images.png') });
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
});

test('home page: the genre name fits the small cards of a phone', async () => {
    const { page } = await openHome({ viewport: { width: 390, height: 844 } });
    try {
        const cards = await readCardTitles(page);
        for (const card of cards) {
            assert.ok(card.visible && card.inside && card.centered, JSON.stringify(card));
            // Smaller than on a large screen, still clearly larger than the text under the card.
            assert.ok(card.fontSize >= card.baseFontSize * 1.3, JSON.stringify(card));
        }
        await page.screenshot({ path: path.join(OUTPUT, 'home-phone.png') });
    } finally {
        await page.close();
    }
});

test('home page: with the ElegantFin theme, the cards show only their title (no "?")', { skip: !fs.existsSync(process.env.THEME_CSS || '') }, async () => {
    // Installed like a user does: Dashboard > General > Custom CSS.
    const branding = await jf.request('GET', '/System/Configuration/branding', { token: session.token });
    await jf.request('POST', '/System/Configuration/branding', {
        token: session.token,
        json: Object.assign({}, branding, { CustomCss: fs.readFileSync(process.env.THEME_CSS, 'utf8') })
    });
    const { page, errors } = await openHome();
    try {
        await page.waitForFunction(() => Array.from(document.styleSheets).some((sheet) => {
            try {
                return Array.from(sheet.cssRules).some((rule) => rule.cssText.includes('cardDefaultText'));
            } catch (e) {
                return false;
            }
        }) && document.querySelectorAll('style').length > 0, null, { timeout: 15000 });
        await page.waitForTimeout(1000);
        const cards = await page.evaluate(() => Array.from(document.querySelectorAll('#indexPage:not(.hide) .genresSectionPlugin .genresSection-card')).map((card) => {
            const generated = [];
            for (const el of [card, ...card.querySelectorAll('*')]) {
                for (const pseudo of ['::before', '::after']) {
                    const content = getComputedStyle(el, pseudo).content;
                    if (content && content !== 'none' && content !== 'normal' && content !== '""') {
                        generated.push(el.className + pseudo + ' ' + content);
                    }
                }
            }
            const title = card.querySelector('.cardImageContainer > .cardDefaultText');
            return { text: card.innerText.trim(), title: title.textContent, color: getComputedStyle(title).color, generated };
        }));
        assert.ok(cards.length >= 5);
        for (const card of cards) {
            assert.equal(card.text, card.title, JSON.stringify(card));
            assert.notEqual(card.color, 'rgba(0, 0, 0, 0)', JSON.stringify(card));
            assert.ok(!card.generated.some((g) => g.includes('?')), JSON.stringify(card));
        }
        await page.locator('.genresSectionPlugin').screenshot({ path: path.join(OUTPUT, 'cards-elegantfin.png') });

        // The genre page takes the theme too: it is made of the components of the web client.
        await page.click('.genresSection-card[data-genre-id="science-fiction"]');
        await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
        await page.waitForTimeout(1000);
        const genre = await readGenrePage(page);
        assert.equal(genre.sections.length, 2);
        assert.ok(genre.notFoundHidden);
        await page.screenshot({ path: path.join(OUTPUT, 'genre-elegantfin.png') });
        // ElegantFin leaves room for a row of tabs on the pages that have one: not on this one.
        await assertTopLikeNativePages(page);
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
        await jf.request('POST', '/System/Configuration/branding', { token: session.token, json: Object.assign({}, branding, { CustomCss: branding.CustomCss || '' }) });
    }
});

test('home page: an image that is not 16:9 is shown whole, not cropped nor zoomed', async () => {
    // The only Western movie (Unforgiven) has a 4:3 backdrop with a red band at the top and a blue one at the bottom.
    const { page, errors } = await openHome();
    try {
        const card = '.genresSectionPlugin .genresSection-card[data-genre-id="western"]';
        await page.waitForSelector(card);
        // Shown first so that it is in the viewport (presentation only).
        await page.evaluate((selector) => {
            const element = document.querySelector(selector);
            element.parentNode.insertBefore(element, element.parentNode.firstChild);
        }, card);
        await page.waitForTimeout(1000);

        // Pixels of the card as displayed: both bands are visible, so the image is not cropped.
        const screenshot = await page.locator(card + ' .cardImageContainer').screenshot();
        const pixels = await page.evaluate(async (data) => {
            const img = new Image();
            await new Promise((resolve) => {
                img.onload = resolve;
                img.src = 'data:image/png;base64,' + data;
            });
            const canvas = document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            const context = canvas.getContext('2d');
            context.drawImage(img, 0, 0);
            const at = (x, y) => Array.from(context.getImageData(Math.round(x * (img.width - 1)), Math.round(y * (img.height - 1)), 1, 1).data.slice(0, 3));
            return { top: at(0.5, 0.03), bottom: at(0.5, 0.97) };
        }, screenshot.toString('base64'));
        await page.locator(card).screenshot({ path: path.join(OUTPUT, 'card-4-3.png') });
        const [tr, tg, tb] = pixels.top;
        const [br, bg, bb] = pixels.bottom;
        assert.ok(tr > tg + 50 && tr > tb + 50, 'red band at the top: ' + JSON.stringify(pixels));
        assert.ok(bb > br + 50 && bb > bg + 50, 'blue band at the bottom: ' + JSON.stringify(pixels));

        // The image is the 4:3 backdrop, shown whole by the "coveredImage coveredImage-contain" classes of the web client.
        const layout = await page.evaluate(async (selector) => {
            const image = document.querySelector(selector + ' .cardImageContainer');
            // The last layer is the image, under the black veil.
            const url = getComputedStyle(image).backgroundImage.match(/url\("?([^")]+)"?\)\s*$/)[1];
            const natural = await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
                img.onerror = reject;
                img.src = url;
            });
            return { natural, backgroundSize: getComputedStyle(image).backgroundSize, classes: image.className };
        }, card);
        assert.equal(layout.natural.width * 3, layout.natural.height * 4, JSON.stringify(layout));
        assert.match(layout.backgroundSize, /^contain(, contain)*$/);
        assert.match(layout.classes, /\bcoveredImage coveredImage-contain\b/);
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
});

/** Offsets of a home section: from its top to its title, and from its title to its first card. */
function sectionOffsets(page, selector) {
    return page.evaluate((sel) => {
        // A native home section titled with a "more" link (recently added...), or the sections of the selector.
        const sections = sel ? Array.from(document.querySelectorAll(sel))
            : [Array.from(document.querySelectorAll('#indexPage:not(.hide) #homeTab .sections .verticalSection'))
                .find((s) => !s.closest('.genresSectionPlugin') && s.querySelector('.sectionTitleTextButton .sectionTitle') && s.querySelector('.card'))];
        return sections.map((section) => {
            const title = section.querySelector('.sectionTitle');
            const card = section.querySelector('.card');
            const top = section.getBoundingClientRect().top;
            return {
                titleOffset: Math.round(title.getBoundingClientRect().top - top),
                cardOffset: Math.round(card.getBoundingClientRect().top - title.getBoundingClientRect().top),
                titleLeft: Math.round(title.getBoundingClientRect().left),
                titleFont: getComputedStyle(title).fontSize
            };
        });
    }, selector);
}

test('home and genre pages: the section titles have the markup and spacing of the titles of the home sections', async () => {
    const { page } = await openHome({ viewport: { width: 1400, height: 1200 } });
    try {
        await page.waitForTimeout(1000);
        const [native] = await sectionOffsets(page, null);
        assert.ok(native, 'a native home section with a "more" link');
        const ours = await sectionOffsets(page, '#indexPage:not(.hide) .genresSectionPlugin');
        assert.deepEqual(ours, [native]);
        const markup = '.sectionTitleContainer.sectionTitleContainer-cards.padded-left > a.sectionTitleTextButton > h2.sectionTitle.sectionTitle-cards';
        assert.equal(await page.locator('#indexPage:not(.hide) .genresSectionPlugin > ' + markup).count(), 1);

        await page.goto(jf.BASE + '/web/#/genressection?genre=science-fiction');
        await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
        await page.waitForTimeout(500);
        const genre = await sectionOffsets(page, '#fallbackPage .genresSectionView .verticalSection:not(.hide)');
        assert.equal(genre.length, 2);
        assert.deepEqual(genre, [native, native]);
        assert.equal(await page.locator('#fallbackPage .genresSectionView .verticalSection > ' + markup).count(), 2);
    } finally {
        await page.close();
    }
});

test('the cards and the genre page use the classes of the web client; the plugin styles only the genre name', async () => {
    const { page, errors } = await openHome();
    try {
        // Classes with a rule in the style sheets of the page, classes of the native elements, classes of the plugin.
        const collect = (root) => page.evaluate((rootSelector) => {
            const styled = new Set();
            const walk = (rules) => {
                for (const rule of rules) {
                    if (rule.selectorText) {
                        for (const match of rule.selectorText.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
                            styled.add(match[1]);
                        }
                    }
                    if (rule.cssRules) {
                        walk(rule.cssRules);
                    }
                }
            };
            for (const sheet of document.styleSheets) {
                try {
                    walk(sheet.cssRules);
                } catch (e) {
                    // Cross-origin style sheet.
                }
            }
            const ours = new Set();
            for (const el of document.querySelectorAll(rootSelector + ', ' + rootSelector + ' *')) {
                el.classList.forEach((c) => ours.add(c));
            }
            const native = new Set();
            for (const el of document.querySelectorAll('[class]')) {
                if (!el.closest('.genresSectionPlugin, .genresSectionView')) {
                    el.classList.forEach((c) => native.add(c));
                }
            }
            return {
                styled: Array.from(styled),
                ours: Array.from(ours),
                native: Array.from(native),
                sheets: Array.from(document.querySelectorAll('link[rel=stylesheet], style')).map((e) => e.href || e.textContent.slice(0, 80))
            };
        }, root);

        const views = await jf.request('GET', '/UserViews?userId=' + session.userId, { token: session.token });
        const movies = views.Items.find((view) => view.CollectionType === 'movies');
        const home = await collect('#indexPage:not(.hide) .genresSectionPlugin');
        // Native elements of a library page: classes of the web client that only change its behaviour (no style).
        await page.goto(jf.BASE + '/web/#/movies?topParentId=' + movies.Id);
        await page.waitForSelector('.page:not(.hide) .itemsContainer .card', { timeout: 20000 });
        const library = await collect('.genresSectionView');
        await page.goto(jf.BASE + '/web/#/genressection?genre=science-fiction');
        await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
        const genre = await collect('#fallbackPage .genresSectionView');

        const styled = new Set([...home.styled, ...library.styled, ...genre.styled]);
        const native = new Set([...home.native, ...library.native, ...genre.native]);
        // Message of the web client for an empty list (NoItemsMessage), not shown on these pages.
        native.add('noItemsMessage');
        const isPlugin = (c) => /^genresSection/.test(c);
        for (const c of [...home.ours, ...genre.ours]) {
            if (isPlugin(c)) {
                // The classes of the plugin only identify its elements. One exception: the cards of the section, to keep
                // the "cardDefaultText" of their name readable and safe from the themes (genres-section.css).
                if (c !== 'genresSection-card' && c !== 'genresSectionPlugin') {
                    assert.ok(!styled.has(c), 'styled class of the plugin: ' + c);
                }
            } else {
                assert.ok(styled.has(c) || native.has(c), 'class unknown to the web client: ' + c);
            }
        }
        // The style sheet of the plugin only styles the "cardDefaultText" of the cards of the section.
        const css = await (await jf.request('GET', '/GenresSection/client.css', { raw: true })).text();
        for (const match of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@]+)\{/g)) {
            const selector = match[1].trim();
            if (!selector.startsWith('supports')) {
                for (const part of selector.split(',')) {
                    assert.match(part.trim(), /^\.genresSectionPlugin \.genresSection-card \.cardImageContainer( > \.cardDefaultText(::before|::after)?)?$/, part);
                }
            }
        }
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
});

test('home page: the section is not reloaded on its own', async () => {
    const { page, errors } = await openHome();
    try {
        const requests = [];
        page.on('request', (request) => {
            if (request.url().includes('/GenresSection/Section')) {
                requests.push(request.url());
            }
        });
        await page.evaluate(() => {
            document.querySelector('.genresSectionPlugin').genresSectionMarker = true;
            // As after some time on the home page.
            window.GenresSectionPlugin.expireCache();
        });
        // The home page changes (scrolling, other sections...).
        await page.mouse.wheel(0, 600);
        await page.evaluate(() => document.querySelector('#homeTab .sections').appendChild(document.createElement('span')));
        await page.waitForTimeout(3000);
        assert.equal(requests.length, 0);
        assert.equal(await page.evaluate(() => document.querySelector('.genresSectionPlugin').genresSectionMarker === true), true);
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
});

/** Errors of the server (4xx/5xx answers) seen by the page. */
function watchServerErrors(page) {
    const failures = [];
    page.on('response', (response) => {
        if (response.status() >= 400 && response.url().startsWith(jf.BASE)) {
            failures.push(response.status() + ' ' + response.url());
        }
    });
    return failures;
}

const GENRE_CARDS = '#fallbackPage .genresSectionView .card';

/** What the genre page shows, and whether the "page not found" content of the web client is hidden. */
function readGenrePage(page) {
    return page.evaluate(() => {
        const view = document.querySelector('#fallbackPage .genresSectionView');
        const visible = (el) => el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
        const sections = Array.from(view.querySelectorAll('.verticalSection')).filter(visible).map((section) => ({
            title: section.querySelector('.sectionTitle').textContent,
            items: Array.from(section.querySelectorAll('.card .cardText-first')).map((e) => e.textContent)
        }));
        const others = Array.from(document.querySelectorAll('#fallbackPage > :not(.genresSectionView)'));
        const header = document.querySelector('.skinHeader .pageTitle');
        return {
            sections,
            title: visible(view.querySelector('.genresSectionView-title')) ? view.querySelector('.genresSectionView-title').textContent : null,
            headerTitle: visible(header) ? header.innerText : null,
            documentTitle: document.title,
            pageText: document.querySelector('#fallbackPage').innerText,
            notFoundHidden: others.length > 0 && others.every((el) => !visible(el)),
            appBar: Array.from(document.querySelectorAll('.MuiAppBar-root, .skinHeader')).some(visible)
        };
    });
}

test('genre page: a click on a card opens it in the web client, movies and series separated', async () => {
    const { page, errors } = await openHome();
    const failures = watchServerErrors(page);
    try {
        await page.click('.genresSection-card[data-genre-id="science-fiction"]');
        await page.waitForURL(/\/web\/#\/genressection\?genre=science-fiction$/);
        await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
        await page.waitForTimeout(500);
        const content = await readGenrePage(page);
        assert.deepEqual(content.sections, [
            { title: 'Films', items: ['Alien', 'The Thing'] },
            { title: 'Séries', items: ['Stranger Things', 'The Expanse'] }
        ]);
        // A page of the web client: its header, the title of the genre, not its "page not found" text.
        assert.ok(content.appBar);
        assert.equal(content.title, 'Science-Fiction');
        assert.equal(content.documentTitle, 'Science-Fiction');
        assert.ok(content.notFoundHidden);
        assert.doesNotMatch(content.pageText, /introuvable/i);

        // Components of the web client, upgraded by it.
        const components = await page.evaluate(() => ({
            select: document.querySelector('.genresSectionView-sortSelect').classList.contains('emby-select'),
            label: document.querySelector('.genresSectionView .selectContainer .selectLabel').textContent,
            arrow: !!document.querySelector('.genresSectionView .selectContainer .selectArrow')
        }));
        assert.ok(components.select);
        assert.equal(components.label, 'Trier par');
        assert.ok(components.arrow);
        await page.screenshot({ path: path.join(OUTPUT, 'genre.png') });

        // Sort: by year.
        await page.selectOption('.genresSectionView-sortSelect', 'year');
        assert.deepEqual((await readGenrePage(page)).sections[0].items, ['The Thing', 'Alien']);
        await page.selectOption('.genresSectionView-sortSelect', 'name');

        // A card opens the item, and the back button of the browser comes back to the genre.
        await clickCard(page, GENRE_CARDS);
        await page.waitForURL(/\/web\/#\/details\?id=/);
        await page.waitForSelector('.itemName, .detailPagePrimaryContainer', { timeout: 20000 });
        await page.goBack();
        await page.waitForURL(/#\/genressection\?genre=science-fiction$/);
        await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
        assert.equal((await readGenrePage(page)).sections.length, 2);

        // Another genre, then the home page: the section is still there.
        await page.goto(jf.BASE + '/web/#/genressection?genre=horreur');
        await page.waitForFunction(() => document.querySelector('#fallbackPage .genresSectionView[data-genre-id="horreur"] .card'), null, { timeout: 20000 });
        assert.deepEqual((await readGenrePage(page)).sections.map((s) => s.title), ['Films', 'Séries']);
        await page.goto(jf.BASE + '/web/#/home');
        await page.waitForSelector('#indexPage:not(.hide) .genresSectionPlugin .genresSection-card', { timeout: 20000 });
        assert.deepEqual(errors, []);
        assert.deepEqual(failures, []);
    } finally {
        await page.close();
    }
});

test('genre page: the cards have the size of the cards of the Movies library', async () => {
    const views = await jf.request('GET', '/UserViews?userId=' + session.userId, { token: session.token });
    const movies = views.Items.find((view) => view.CollectionType === 'movies');
    assert.ok(movies, JSON.stringify(names(views.Items)));
    const measure = (page, selector) => page.$eval(selector, (card) => {
        const image = card.querySelector('.cardImageContainer').getBoundingClientRect();
        const container = card.closest('.itemsContainer');
        return {
            width: Math.round(card.getBoundingClientRect().width * 10) / 10,
            imageWidth: Math.round(image.width * 10) / 10,
            imageHeight: Math.round(image.height * 10) / 10,
            left: Math.round(container.getBoundingClientRect().left + parseFloat(getComputedStyle(container).paddingLeft)),
            titleFont: getComputedStyle(card.querySelector('.cardText-first')).fontSize
        };
    });
    for (const viewport of [{ width: 1400, height: 900 }, { width: 390, height: 844 }]) {
        const { page } = await openHome({ viewport });
        try {
            // The Movies library of the web client, "Movies" tab: a grid of its own cards.
            await page.goto(jf.BASE + '/web/#/movies?topParentId=' + movies.Id);
            await page.waitForSelector('.page:not(.hide) .itemsContainer.vertical-wrap .card.portraitCard', { timeout: 20000 });
            await page.waitForTimeout(500);
            const native = await measure(page, '.page:not(.hide) .itemsContainer.vertical-wrap .card.portraitCard');

            await page.goto(jf.BASE + '/web/#/genressection?genre=horreur');
            await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
            const ours = await measure(page, GENRE_CARDS);
            assert.deepEqual(ours, native, JSON.stringify(viewport));
            assert.ok(ours.imageHeight > ours.imageWidth);
            if (viewport.width < 500) {
                await page.screenshot({ path: path.join(OUTPUT, 'genre-phone.png') });
            }
        } finally {
            await page.close();
        }
    }
});

test('genre page: in the legacy layout, the genre is the title of the header', async () => {
    const { page, errors } = await openHome({ layout: 'desktop-legacy' });
    const failures = watchServerErrors(page);
    try {
        await page.click('.genresSection-card[data-genre-id="science-fiction"]');
        await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
        await page.waitForTimeout(500);
        const content = await readGenrePage(page);
        assert.equal(content.headerTitle, 'Science-Fiction');
        assert.equal(content.title, null);
        assert.ok(content.notFoundHidden);
        assert.equal(content.sections.length, 2);
        await page.screenshot({ path: path.join(OUTPUT, 'genre-legacy.png') });

        // Back button of the header.
        await page.click('.skinHeader .headerBackButton');
        await page.waitForSelector('#indexPage:not(.hide) .genresSectionPlugin .genresSection-card', { timeout: 20000 });
        assert.deepEqual(errors, []);
        assert.deepEqual(failures, []);
    } finally {
        await page.close();
    }
});

/** Space between the top of the window and the content of the page (title of the genre or of the search page). */
async function pageTop(page, url, selector) {
    await page.goto(jf.BASE + url);
    await page.waitForSelector(selector, { timeout: 20000 });
    await page.waitForTimeout(500);
    return page.$eval(selector, (el) => {
        const p = el.closest('.page');
        return { paddingTop: getComputedStyle(p).paddingTop, className: p.className };
    });
}

/** The genre page has the top space of the native pages without tabs (search page), with or without theme. */
async function assertTopLikeNativePages(page) {
    const native = await pageTop(page, '/web/#/search', '.page:not(.hide) .searchFields, .page:not(.hide) input[type=search]');
    const ours = await pageTop(page, '/web/#/genressection?genre=horreur', GENRE_CARDS);
    assert.ok(/noSecondaryNavPage/.test(native.className), native.className);
    assert.equal(ours.paddingTop, native.paddingTop, JSON.stringify({ native, ours }));
}

test('genre page: no empty space at the top, like the native pages without tabs', async () => {
    for (const layout of [undefined, 'desktop-legacy']) {
        const { page } = await openHome({ layout });
        try {
            await assertTopLikeNativePages(page);
        } finally {
            await page.close();
        }
    }
});

test('genre page: in the apps, the back button of the header goes back (navigation through the router)', async () => {
    const { page, errors } = await openHome({ viewport: { width: 1180, height: 820 } });
    try {
        // The apps (iOS, Android...) expose NativeShell: the web client then shows a back button in its header.
        await page.evaluate(() => {
            window.NativeShell = { AppHost: { supports: () => false } };
        });
        const back = page.locator('header button[aria-label="Retour"]');
        await page.click('.genresSection-card[data-genre-id="science-fiction"]');
        await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
        // The page was opened by the router of the web client, like with its own cards.
        assert.equal(typeof (await page.evaluate(() => window.history.state && window.history.state.idx)), 'number');

        // Poster -> item -> back -> genre -> back -> home.
        await clickCard(page, GENRE_CARDS);
        await page.waitForURL(/#\/details\?id=/);
        await page.waitForSelector('.itemName, .detailPagePrimaryContainer', { timeout: 20000 });
        assert.equal(typeof (await page.evaluate(() => window.history.state && window.history.state.idx)), 'number');
        await back.first().click();
        await page.waitForURL(/#\/genressection\?genre=science-fiction$/);
        await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
        await page.waitForTimeout(500);
        await back.first().click();
        await page.waitForURL(/#\/home$/);
        await page.waitForSelector('#indexPage:not(.hide) .genresSectionPlugin .genresSection-card', { timeout: 20000 });
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
});

/** Clicks a card like a user, near the top left corner of its image (on the image or on the hover buttons layer). */
async function clickCard(page, selector) {
    const box = await page.locator(selector).first().locator('.cardScalable').boundingBox();
    await page.mouse.click(box.x + 20, box.y + 20);
}

/** Style of the focused element: zoom of its card box and border of its image, as drawn by the web client. */
function readFocus(page) {
    return page.evaluate(() => {
        const card = document.activeElement && document.activeElement.closest('.card');
        if (!card) {
            return { tag: document.activeElement ? document.activeElement.tagName : null };
        }
        return {
            mine: card.classList.contains('genresSection-card') || card.classList.contains('genresSectionView-card'),
            tag: card.tagName,
            focused: document.activeElement === card,
            transform: getComputedStyle(card.querySelector('.cardBox')).transform
        };
    });
}

test('TV layout: the cards are selected with the arrow keys and highlighted like the native cards', async () => {
    const { page, errors } = await openHome();
    try {
        await page.evaluate(() => window.localStorage.setItem('layout', 'tv'));
        await page.reload();
        await page.waitForSelector('#indexPage:not(.hide) .genresSectionPlugin button.genresSection-card', { timeout: 30000 });
        await page.waitForTimeout(1000);

        // A native card of the home page, focused: the reference.
        await page.focus('#indexPage:not(.hide) .verticalSection:not(.genresSectionPlugin) button.card');
        await page.waitForTimeout(400);
        const native = await readFocus(page);
        assert.equal(native.tag, 'BUTTON');
        assert.notEqual(native.transform, 'none');

        // Arrow keys from the first genre card to the second.
        await page.focus('.genresSectionPlugin .genresSection-card');
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(400);
        let focus = await readFocus(page);
        assert.ok(focus.mine && focus.focused, JSON.stringify(focus));
        assert.equal(focus.transform, native.transform);
        await page.screenshot({ path: path.join(OUTPUT, 'tv-home-focus.png') });

        // OK opens the genre page; the focus is on its first card, and moves with the arrow keys.
        const genreId = await page.evaluate(() => document.activeElement.getAttribute('data-genre-id'));
        await page.keyboard.press('Enter');
        await page.waitForURL(new RegExp('#/genressection\\?genre=' + genreId + '$'));
        await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
        await page.waitForFunction(() => document.activeElement && document.activeElement.classList.contains('genresSectionView-card'), null, { timeout: 10000 });
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(400);
        focus = await readFocus(page);
        assert.ok(focus.mine && focus.focused, JSON.stringify(focus));
        assert.equal(focus.tag, 'BUTTON');
        assert.equal(focus.transform, native.transform);
        await page.screenshot({ path: path.join(OUTPUT, 'tv-genre-focus.png') });

        // OK opens the item.
        await page.keyboard.press('Enter');
        await page.waitForURL(/#\/details\?id=/);
        await page.waitForSelector('.itemName, .detailPagePrimaryContainer', { timeout: 20000 });
        assert.deepEqual(errors, []);
    } finally {
        await page.evaluate(() => window.localStorage.removeItem('layout')).catch(() => {});
        await page.close();
    }
});

test('genre page: the mouse over a card shows the buttons of the web client, which work', async () => {
    const { page, errors } = await openHome();
    try {
        await page.goto(jf.BASE + '/web/#/genressection?genre=science-fiction');
        await page.waitForSelector(GENRE_CARDS, { timeout: 20000 });
        const card = page.locator(GENRE_CARDS).first();
        const overlay = card.locator('.cardOverlayContainer');
        assert.equal(await overlay.evaluate((e) => getComputedStyle(e).opacity), '0');
        await card.hover();
        await page.waitForTimeout(500);
        assert.equal(await overlay.evaluate((e) => getComputedStyle(e).opacity), '1');
        await page.screenshot({ path: path.join(OUTPUT, 'genre-hover.png') });

        // The favorite button of the web client (emby-ratingbutton) marks the item.
        const itemId = await card.getAttribute('data-id');
        const favorite = card.locator('button[is="emby-ratingbutton"]');
        await favorite.click();
        await page.waitForFunction(async ([id, token, user]) => {
            const r = await fetch('/Users/' + user + '/Items/' + id, { headers: { Authorization: 'MediaBrowser Token="' + token + '"' } });
            return (await r.json()).UserData.IsFavorite === true;
        }, [itemId, session.token, session.userId], { timeout: 10000, polling: 500 });
        await favorite.click();
        await page.waitForFunction(async ([id, token, user]) => {
            const r = await fetch('/Users/' + user + '/Items/' + id, { headers: { Authorization: 'MediaBrowser Token="' + token + '"' } });
            return (await r.json()).UserData.IsFavorite === false;
        }, [itemId, session.token, session.userId], { timeout: 10000, polling: 500 });
        // Still on the genre page: the buttons do not open the item.
        assert.match(page.url(), /#\/genressection\?genre=science-fiction$/);

        // A click on the card (overlay) opens the item.
        await clickCard(page, GENRE_CARDS);
        await page.waitForURL(/#\/details\?id=/);
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
});

test('genre page: opened directly, and from the address of the previous versions', async () => {
    const { page, errors } = await openHome();
    try {
        await page.goto(jf.BASE + '/GenresSection/Genre?id=science-fiction');
        await page.waitForURL(/\/web\/#\/genressection\?genre=science-fiction$/);
        await page.waitForSelector(GENRE_CARDS, { timeout: 30000 });
        await page.reload();
        await page.waitForSelector(GENRE_CARDS, { timeout: 30000 });
        assert.equal((await readGenrePage(page)).sections.length, 2);

        await page.goto(jf.BASE + '/web/#/genressection?genre=unknown');
        await page.waitForSelector('#fallbackPage .genresSectionView-message:not(.hide)', { timeout: 20000 });
        assert.match(await page.textContent('.genresSectionView-message'), /n'existe pas/);
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
});

test('configuration page: genres can be removed and added, and the settings are saved', async () => {
    const { page } = await openHome();
    try {
        await page.goto(jf.BASE + '/web/#/configurationpage?name=Genres%20Section');
        await page.waitForSelector('#GenresSectionConfigPage .gs-genre-row');
        const initialCount = await page.locator('.gs-genre-row').count();
        const defaults = (await jf.getPluginConfiguration(session.token, PLUGIN_ID)).Genres.length;
        assert.equal(initialCount, defaults);

        // Remove "Horreur", add "Frissons".
        const horror = await rowIndex(page, 'Horreur');
        assert.ok(horror >= 0);
        await page.locator('.gs-genre-row').nth(horror).locator('.gs-genre-remove').click();
        await page.click('#AddGenre');
        const added = page.locator('.gs-genre-row').last();
        await added.locator('.gs-genre-name').fill('Frissons');
        await added.locator('.gs-genre-pattern').fill('Horror;Épouvante-horreur');
        await page.fill('#SectionTitle', 'Par genre');
        await page.click('#AnalyzeGenres');
        await page.waitForFunction(() => /Horror/.test(document.querySelector('.gs-genre-row:last-child .gs-genre-matches').textContent));
        await page.click('#GenresSectionConfigForm button[type=submit]');
        await page.waitForTimeout(1500);

        const saved = await jf.getPluginConfiguration(session.token, PLUGIN_ID);
        assert.equal(saved.SectionTitle, 'Par genre');
        assert.equal(saved.Genres.length, defaults);
        assert.ok(!saved.Genres.some((g) => g.Name === 'Horreur'));
        assert.equal(saved.Genres[saved.Genres.length - 1].Pattern, 'Horror;Épouvante-horreur');

        const section = await jf.request('GET', '/GenresSection/Section', { token: session.token });
        assert.equal(section.Title, 'Par genre');
        const frissons = section.Genres.find((g) => g.Name === 'Frissons');
        assert.equal(frissons.MovieCount, 2); // Alien (Horror) + Halloween (Épouvante-horreur), not "Horreur"
        assert.equal(frissons.SeriesCount, 1);
        assert.ok(!section.Genres.some((g) => g.Id === 'horreur'));

        // Reloading the page shows the saved values.
        await page.reload();
        await page.waitForSelector('#GenresSectionConfigPage .gs-genre-row');
        assert.equal(await page.inputValue('#SectionTitle'), 'Par genre');
        await page.waitForFunction(() => document.querySelectorAll('.gs-genre-row').length > 0);
        assert.ok((await rowIndex(page, 'Frissons')) >= 0);

        // "Restore the default genres" brings them back.
        await page.click('#ResetGenres');
        await page.waitForFunction(() => Array.from(document.querySelectorAll('.gs-genre-name')).some((i) => i.value === 'Horreur'));
        await page.click('#GenresSectionConfigForm button[type=submit]');
        await page.waitForTimeout(1500);
        const restored = await jf.getPluginConfiguration(session.token, PLUGIN_ID);
        assert.ok(restored.Genres.some((g) => g.Name === 'Horreur'));
        assert.ok(!restored.Genres.some((g) => g.Name === 'Frissons'));
    } finally {
        await page.close();
    }
});

test('the configuration survives a restart (XML storage)', async () => {
    const configuration = await jf.getPluginConfiguration(session.token, PLUGIN_ID);
    configuration.Genres = configuration.Genres.filter((g) => g.Id !== 'western');
    configuration.SectionPosition = 0;
    await jf.setPluginConfiguration(session.token, PLUGIN_ID, configuration);

    await jf.request('POST', '/System/Restart', { token: session.token });
    await jf.sleep(5000);
    await jf.waitForServer(180000);
    session = await jf.login();

    const reloaded = await jf.getPluginConfiguration(session.token, PLUGIN_ID);
    assert.equal(reloaded.Genres.length, configuration.Genres.length);
    assert.ok(!reloaded.Genres.some((g) => g.Id === 'western'));
    assert.equal(reloaded.SectionPosition, 0);

    // And the section still works after the restart (script injected, section placed first).
    const { page } = await openHome();
    try {
        const first = await page.evaluate(() => {
            const container = document.querySelector('#indexPage:not(.hide) #homeTab .sections');
            const visible = Array.from(container.children)
                .filter((el) => el.id !== 'hssLoadingIndicator' && el.childElementCount > 0 && getComputedStyle(el).display !== 'none')
                .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
            return visible[0].classList.contains('genresSectionPlugin');
        });
        assert.equal(first, true);
    } finally {
        await page.close();
    }
});
