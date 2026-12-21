'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHome, settle, sectionTitles, HSS_HOME, SECTION_DATA } = require('./helpers');

function container(document) {
    return document.querySelector('#homeTab .sections');
}

test('inserts the section at the configured position of the standard home page', async () => {
    const { document } = createHome();
    await settle();

    assert.deepEqual(sectionTitles(container(document)), ['Mes médias', '[GENRES]', 'Reprendre', 'Derniers films']);
    const section = document.querySelector('.genresSectionPlugin');
    assert.equal(section.querySelector('.sectionTitle').textContent, 'Genres');
    assert.equal(document.querySelectorAll('.genresSectionPlugin').length, 1);
    // Never in the favorites tab.
    assert.equal(document.querySelector('#favoritesTab .genresSectionPlugin'), null);
});

test('renders one card per genre with the card markup of the web client', async () => {
    const { document } = createHome();
    await settle();

    const cards = Array.from(document.querySelectorAll('.genresSection-card'));
    assert.deepEqual(cards.map((c) => c.getAttribute('data-genre-id')), ['action', 'horreur', 'science-fiction']);
    assert.deepEqual(cards.map((c) => c.querySelector('.genresSection-cardTitle').textContent), ['Action', 'Horreur', 'Science-Fiction']);

    // Same structure and classes as the 16:9 cards of the web client (cardBuilder): same size as the other sections.
    for (const card of cards) {
        assert.ok(card.matches('.card.overflowBackdropCard.card-hoverable'), card.className);
        assert.ok(card.querySelector(':scope > .cardBox.cardBox-bottompadded > .cardScalable > .cardPadder.cardPadder-overflowBackdrop'));
        assert.ok(card.querySelector(':scope > .cardBox > .cardScalable > a.cardImageContainer.cardContent'));
        // No text under the image (neither the name nor the counts), and no icon: only the title on the image.
        assert.equal(card.querySelectorAll(':scope > .cardBox > .cardText').length, 0);
        assert.equal(card.querySelector('.cardText-first, .cardText-secondary'), null);
        assert.equal(card.querySelector('.cardImageIcon'), null);
        assert.equal(card.querySelector('.cardPadder').childNodes.length, 0);
        assert.equal(card.querySelectorAll('.cardText').length, 0);
    }
    // The cards are in the scroller of the web client, like the other home sections.
    const section = document.querySelector('.genresSectionPlugin');
    const slider = section.querySelector(':scope > div[is="emby-scroller"].padded-top-focusscale.padded-bottom-focusscale > .itemsContainer.scrollSlider.focuscontainer-x');
    assert.ok(slider);
    assert.equal(slider.children.length, 3);
    // An "emby-itemscontainer" without the context menu and multi-selection meant for library items.
    assert.equal(slider.getAttribute('is'), 'emby-itemscontainer');
    assert.equal(slider.getAttribute('data-multiselect'), 'false');
    assert.equal(slider.getAttribute('data-contextmenu'), 'false');
    // The home page of the web client pauses and resumes the items containers of its sections.
    slider.pause();
    assert.equal(await slider.resume({ refresh: true }), false);

    const link = (card) => card.querySelector('.cardImageContainer');
    const image = (card) => card.querySelector('.cardImageContainer > .genresSection-cardImage');
    assert.match(image(cards[0]).style.backgroundImage, /Items\/aaa\/Images\/Backdrop\?maxWidth=720&quality=90&tag=t1/);
    assert.match(image(cards[2]).style.backgroundImage, /Items\/ccc\/Images\/Primary/);
    assert.equal(image(cards[1]), null);
    // The image is shown whole, not cropped to the card: no "coveredImage" (background-size: cover) of the web client.
    for (const card of cards) {
        assert.ok(!link(card).classList.contains('coveredImage'));
        assert.equal(link(card).style.backgroundImage, '');
    }
    // Layers of a card with an image: blurred fill, whole image, shade, then the title on top.
    assert.deepEqual(Array.from(link(cards[0]).children).map((e) => e.className),
        ['genresSection-cardFill', 'genresSection-cardImage', 'genresSection-cardShade', 'genresSection-cardTitle']);
    assert.equal(cards[0].querySelector('.genresSection-cardFill').style.backgroundImage, image(cards[0]).style.backgroundImage);
    assert.deepEqual(Array.from(link(cards[1]).children).map((e) => e.className), ['genresSection-cardTitle']);
    // The genre page is a route of the web client, like the links of its own cards.
    assert.equal(link(cards[0]).getAttribute('href'), '#/genressection?genre=action');
    // The counts are only in the tooltip.
    assert.equal(link(cards[0]).title, 'Action (12 films · 1 série)');
    assert.equal(link(cards[0]).getAttribute('aria-label'), 'Action (12 films · 1 série)');
});

test('the name of the genre is written in large on the image, with or without image', async () => {
    const { document } = createHome();
    await settle();

    for (const card of document.querySelectorAll('.genresSection-card')) {
        const link = card.querySelector('.cardImageContainer');
        // Inside the image container, as text of the page. Not the "cardDefaultText" of the web client, which themes
        // restyle as the placeholder of a missing image (ElegantFin hides it and draws a "?").
        const title = link.querySelector(':scope > .genresSection-cardTitle > bdi');
        assert.equal(link.querySelector('.cardDefaultText, .cardText'), null);
        assert.ok(title, card.getAttribute('data-genre-id'));
        assert.equal(title.textContent.length > 0, true);
        assert.equal(link.textContent, title.textContent);
        // The default background of the web client is always there: it shows when the image is missing or fails.
        assert.match(link.className, /\bdefaultCardBackground defaultCardBackground[1-5]\b/);
    }
    const horror = document.querySelector('.genresSection-card[data-genre-id="horreur"] .cardImageContainer');
    assert.equal(horror.querySelector('.genresSection-cardImage'), null);
    assert.ok(!horror.classList.contains('genresSection-cardLink-image'));
    const action = document.querySelector('.genresSection-card[data-genre-id="action"] .cardImageContainer');
    assert.ok(action.classList.contains('genresSection-cardLink-image'));
});

test('uses English texts for an English web client', async () => {
    const home = createHome({ lang: 'en' });
    await settle();
    assert.equal(home.document.querySelector('.genresSection-cardLink').title, 'Action (12 movies · 1 series)');
});

test('the section is not reloaded after a while on the home page', async () => {
    // "Random" background mode: the server returns other images at each request.
    let request = 0;
    const data = () => {
        request++;
        return Object.assign({}, SECTION_DATA, {
            Genres: SECTION_DATA.Genres.map((g) => Object.assign({}, g, { Image: { ItemId: 'img' + request + g.Id, ImageType: 'Backdrop', ImageTag: 't' } }))
        });
    };
    const { document, window, api } = createHome({ api: { data } });
    await settle();
    const section = document.querySelector('.genresSectionPlugin');
    assert.equal(api.calls.length, 1);

    // Some time later the home page changes (other sections refreshed...): the cached data is used, no request.
    window.GenresSectionPlugin.expireCache();
    for (let i = 0; i < 3; i++) {
        container(document).appendChild(document.createElement('span'));
        await settle();
    }
    assert.equal(api.calls.length, 1);
    assert.equal(document.querySelector('.genresSectionPlugin'), section);

    // Back on the home page: the data is fetched again, but other images alone do not rebuild the section.
    window.document.dispatchEvent(new window.Event('viewshow'));
    await settle();
    assert.equal(api.calls.length, 2);
    assert.equal(document.querySelector('.genresSectionPlugin'), section);
    assert.match(section.querySelector('.genresSection-cardImage').style.backgroundImage, /img1action/);
});

test('the scroller of the web client is upgraded once: a misplaced section is rebuilt, never moved', async () => {
    // Like the "emby-scroller" of jellyfin-web, the fake scroller adds its scroll buttons each time it is connected.
    const { document, window } = createHome({ body: VANILLA_EMPTY_FIRST(), embyScroller: true });
    await settle();
    let section = document.querySelector('.genresSectionPlugin');
    assert.ok(section.querySelector('.genresSection-scroller').classList.contains('emby-scroller'));
    assert.equal(section.querySelectorAll('.emby-scrollbuttons').length, 1);
    assert.deepEqual(sectionTitles(container(document)), ['Reprendre', '[GENRES]']);

    // The first section is filled later: the section must go before "Reprendre".
    document.querySelector('.section0').innerHTML = '<h2>Mes médias</h2>';
    await settle();
    assert.deepEqual(sectionTitles(container(document)), ['Mes médias', '[GENRES]', 'Reprendre']);
    const rebuilt = document.querySelector('.genresSectionPlugin');
    assert.notEqual(rebuilt, section, 'a new section replaces the misplaced one');
    assert.equal(document.querySelectorAll('.genresSectionPlugin').length, 1);
    assert.equal(rebuilt.querySelectorAll('.emby-scrollbuttons').length, 1);
    assert.equal(window.scrollerConnections, 2);

    // Already at the right place: nothing is touched any more.
    section = rebuilt;
    container(document).appendChild(document.createComment('mutation'));
    await settle();
    assert.equal(document.querySelector('.genresSectionPlugin'), section);
    assert.equal(window.scrollerConnections, 2);
});

test('the section is rebuilt when its content changes', async () => {
    const { document, window } = createHome();
    await settle();
    const section = document.querySelector('.genresSectionPlugin');

    // Same content after the cache expires: the section is kept.
    window.GenresSectionPlugin.clearCache();
    window.document.dispatchEvent(new window.Event('viewshow'));
    await settle();
    assert.equal(document.querySelector('.genresSectionPlugin'), section);

    // New content (configuration changed, new media...): rebuilt.
    window.ApiClient.data = Object.assign({}, SECTION_DATA, { Title: 'Par genre' });
    window.GenresSectionPlugin.clearCache();
    window.document.dispatchEvent(new window.Event('viewshow'));
    await settle();
    const updated = document.querySelector('.genresSectionPlugin');
    assert.notEqual(updated, section);
    assert.equal(updated.querySelector('.sectionTitle').textContent, 'Par genre');
    assert.equal(document.querySelectorAll('.genresSectionPlugin').length, 1);
});

test('position 0 puts the section first and a large position puts it last', async () => {
    let home = createHome({ api: { data: Object.assign({}, SECTION_DATA, { Position: 0 }) } });
    await settle();
    assert.deepEqual(sectionTitles(container(home.document)), ['[GENRES]', 'Mes médias', 'Reprendre', 'Derniers films']);

    home = createHome({ api: { data: Object.assign({}, SECTION_DATA, { Position: 42 }) } });
    await settle();
    assert.deepEqual(sectionTitles(container(home.document)), ['Mes médias', 'Reprendre', 'Derniers films', '[GENRES]']);
});

test('is inserted again when the home page re-renders its sections', async () => {
    const { document, api } = createHome();
    await settle();

    // The web client (or Home Screen Sections) replaces all the sections.
    container(document).innerHTML = '<div class="verticalSection section0"><h2>A</h2></div><div class="verticalSection section1"><h2>B</h2></div>';
    await settle();

    assert.deepEqual(sectionTitles(container(document)), ['A', '[GENRES]', 'B']);
    // The data is cached: a single request.
    assert.equal(api.calls.length, 1);
});

test('moves to the right place when sections are filled later', async () => {
    const { document } = createHome({ body: VANILLA_EMPTY_FIRST() });
    await settle();
    assert.deepEqual(sectionTitles(container(document)), ['Reprendre', '[GENRES]']);

    // The first section gets its content asynchronously.
    document.querySelector('.section0').innerHTML = '<h2>Mes médias</h2>';
    await settle();
    assert.deepEqual(sectionTitles(container(document)), ['Mes médias', '[GENRES]', 'Reprendre']);
});

function VANILLA_EMPTY_FIRST() {
    return `<div id="indexPage" class="page homePage"><div id="homeTab"><div class="sections homeSectionsContainer">
        <div class="verticalSection section0"></div>
        <div class="verticalSection section1"><h2>Reprendre</h2></div>
    </div></div></div>`;
}

test('waits for the home sections before inserting', async () => {
    const { document } = createHome({ body: '<div id="indexPage" class="page homePage"><div id="homeTab"><div class="sections"></div></div></div>' });
    await settle();
    assert.equal(document.querySelector('.genresSectionPlugin'), null);

    container(document).innerHTML = '<div class="verticalSection section0"><h2>Mes médias</h2></div>';
    await settle();
    assert.notEqual(document.querySelector('.genresSectionPlugin'), null);
});

test('works with Home Screen Sections (sections ordered with CSS order)', async () => {
    const { document } = createHome({ body: HSS_HOME });
    await settle();

    const section = document.querySelector('.genresSectionPlugin');
    assert.ok(section);
    // Visual order: My media (0), Continue (1), Latest movies (2), Next up (3) => position 1 is before "Continue".
    assert.deepEqual(sectionTitles(container(document)), ['My media', '[GENRES]', 'Continue', 'Latest movies', 'Next up']);
    assert.equal(section.style.order, '1');
    // The spinner of Home Screen Sections is not counted as a section.
    assert.equal(document.querySelector('#hssLoadingIndicator').style.order, '2147000000');
});

test('Home Screen Sections: re-inserted after a full re-render and placed last when needed', async () => {
    const { document, window } = createHome({ body: HSS_HOME, api: { data: Object.assign({}, SECTION_DATA, { Position: 10 }) } });
    await settle();
    assert.deepEqual(sectionTitles(container(document)), ['My media', 'Continue', 'Latest movies', 'Next up', '[GENRES]']);
    assert.equal(document.querySelector('.genresSectionPlugin').style.order, '3');

    container(document).innerHTML = '<div style="order:5" class="verticalSection"><h2>X</h2></div><div style="order:4" class="verticalSection"><h2>Y</h2></div>';
    await settle();
    assert.deepEqual(sectionTitles(container(document)), ['Y', 'X', '[GENRES]']);
    assert.equal(window.document.querySelectorAll('.genresSectionPlugin').length, 1);
});

test('Home Screen Sections: pagination appending sections keeps the position', async () => {
    const { document } = createHome({ body: HSS_HOME });
    await settle();

    const page2 = document.createElement('div');
    page2.className = 'verticalSection';
    page2.setAttribute('style', 'order:1000;');
    page2.innerHTML = '<h2>Page 2</h2>';
    container(document).appendChild(page2);
    await settle();

    assert.deepEqual(sectionTitles(container(document)), ['My media', '[GENRES]', 'Continue', 'Latest movies', 'Next up', 'Page 2']);
});

test('only the visible home page gets the section', async () => {
    const { document } = createHome();
    document.querySelector('#indexPage').classList.add('hide');
    await settle();
    // The section was possibly inserted before the class change; it must not be added to a hidden page.
    container(document).innerHTML = '<div class="verticalSection"><h2>A</h2></div>';
    await settle();
    assert.equal(document.querySelector('.genresSectionPlugin'), null);

    document.querySelector('#indexPage').classList.remove('hide');
    await settle();
    assert.notEqual(document.querySelector('.genresSectionPlugin'), null);
});

test('nothing is shown when the section is disabled or empty', async () => {
    let home = createHome({ api: { data: Object.assign({}, SECTION_DATA, { Enabled: false }) } });
    await settle();
    assert.equal(home.document.querySelector('.genresSectionPlugin'), null);

    home = createHome({ api: { data: Object.assign({}, SECTION_DATA, { Genres: [] }) } });
    await settle();
    assert.equal(home.document.querySelector('.genresSectionPlugin'), null);
});

test('an API error does not break the home page', async () => {
    const { document, api } = createHome({ api: { fail: true } });
    await settle();
    assert.equal(document.querySelector('.genresSectionPlugin'), null);
    assert.equal(api.calls.length, 1);
    // Still 4 sections of the web client.
    assert.deepEqual(sectionTitles(container(document)), ['Mes médias', 'Reprendre', 'Derniers films']);
});

test('does nothing before the user is logged in', async () => {
    let home = createHome({ api: null });
    await settle();
    assert.equal(home.document.querySelector('.genresSectionPlugin'), null);

    home = createHome({ api: { userId: null } });
    await settle();
    assert.equal(home.document.querySelector('.genresSectionPlugin'), null);
    assert.equal(home.api.calls.length, 0);
});

test('is rebuilt for another user', async () => {
    const { document, api, window } = createHome();
    await settle();
    assert.equal(document.querySelector('.genresSectionPlugin').getAttribute('data-user-id'), 'user-1');

    api.userId = 'user-2';
    api.data = Object.assign({}, SECTION_DATA, { Genres: [SECTION_DATA.Genres[1]] });
    window.document.dispatchEvent(new window.Event('viewshow'));
    await settle();

    assert.equal(document.querySelector('.genresSectionPlugin').getAttribute('data-user-id'), 'user-2');
    assert.equal(document.querySelectorAll('.genresSection-card').length, 1);
    assert.equal(api.calls.length, 2);
});

test('a card is a plain link to the genre page of the web client', async () => {
    const { document, window } = createHome();
    await settle();

    const card = document.querySelector('.genresSection-card[data-genre-id="horreur"]');
    const event = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    card.querySelector('a').dispatchEvent(event);
    // Nothing intercepts the click: the browser follows the link and the router of the web client opens the page.
    assert.equal(event.defaultPrevented, false);
    assert.equal(card.querySelector('a').href, 'http://jellyfin.local:8096/web/#/genressection?genre=horreur');
    assert.equal(window.GenresSectionPlugin.getGenrePageUrl({ Id: 'a b&c' }), '#/genressection?genre=a%20b%26c');
    assert.equal(window.sessionStorage.getItem('genresSection.auth'), null);
});

test('with the router of the web client, a card opens the genre page through it, like its own cards', async () => {
    const { document, window } = createHome();
    const shown = [];
    window.Emby = { Page: { show: (path) => { shown.push(path); return Promise.resolve(); } } };
    await settle();

    const link = document.querySelector('.genresSection-card[data-genre-id="horreur"] a');
    const event = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.deepEqual(shown, ['#/genressection?genre=horreur']);

    // Ctrl+click is left to the browser (new tab).
    const ctrl = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    link.dispatchEvent(ctrl);
    assert.equal(ctrl.defaultPrevented, false);
    assert.equal(shown.length, 1);
});

test('TV layout: the cards are focusable buttons that the web client highlights', async () => {
    const { document, window } = createHome({ layout: 'tv' });
    const shown = [];
    window.Emby = { Page: { show: (path) => { shown.push(path); return Promise.resolve(); } } };
    await settle();

    const card = document.querySelector('.genresSection-card[data-genre-id="horreur"]');
    assert.equal(card.tagName, 'BUTTON');
    assert.equal(card.type, 'button');
    for (const name of ['card', 'overflowBackdropCard', 'card-hoverable', 'show-focus', 'show-animation']) {
        assert.ok(card.classList.contains(name), name);
    }
    assert.equal(card.querySelectorAll('a, button').length, 0);
    assert.equal(card.getAttribute('aria-label'), 'Horreur (1 film)');
    assert.equal(card.querySelector('.genresSection-cardTitle').textContent, 'Horreur');
    card.focus();
    assert.equal(document.activeElement, card);
    card.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    assert.deepEqual(shown, ['#/genressection?genre=horreur']);

    // Without the router: the hash is changed.
    delete window.Emby;
    document.querySelector('.genresSection-card[data-genre-id="action"]').dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    assert.equal(window.location.hash, '#/genressection?genre=action');
});

test('the section is rebuilt when the layout changes (TV / other)', async () => {
    const { document, window } = createHome();
    await settle();
    assert.equal(document.querySelector('.genresSection-card').tagName, 'DIV');
    document.documentElement.classList.add('layout-tv');
    window.document.dispatchEvent(new window.Event('viewshow'));
    await settle();
    assert.equal(document.querySelectorAll('.genresSectionPlugin').length, 1);
    assert.equal(document.querySelector('.genresSection-card').tagName, 'BUTTON');
});

test('genre names are rendered as text (no HTML injection)', async () => {
    const data = Object.assign({}, SECTION_DATA, {
        Title: '<b>Genres</b>',
        Genres: [{ Id: 'x', Name: '<img src=x onerror="window.hacked=1">', MovieCount: 1, SeriesCount: 0, Image: null }]
    });
    const { document, window } = createHome({ api: { data } });
    await settle();

    assert.equal(document.querySelector('.genresSectionPlugin img'), null);
    assert.equal(document.querySelector('.genresSectionPlugin b'), null);
    assert.equal(document.querySelector('.genresSection-cardTitle').textContent, '<img src=x onerror="window.hacked=1">');
    assert.equal(window.hacked, undefined);
});

test('loading the script twice does not duplicate the section', async () => {
    const { document, window } = createHome();
    window.eval(require('./helpers').readResource('genres-section.js'));
    await settle();
    assert.equal(document.querySelectorAll('.genresSectionPlugin').length, 1);
});
