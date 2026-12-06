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

test('renders one card per genre with its background image, name and counts', async () => {
    const { document } = createHome();
    await settle();

    const cards = Array.from(document.querySelectorAll('.genresSection-card'));
    assert.deepEqual(cards.map((c) => c.getAttribute('data-genre-id')), ['action', 'horreur', 'science-fiction']);
    assert.deepEqual(cards.map((c) => c.querySelector('.genresSection-cardName').textContent), ['Action', 'Horreur', 'Science-Fiction']);
    assert.deepEqual(cards.map((c) => c.querySelector('.genresSection-cardCount').textContent), ['12 films · 1 série', '1 film', '3 séries']);

    const image = cards[0].querySelector('.genresSection-cardImage').style.backgroundImage;
    assert.match(image, /Items\/aaa\/Images\/Backdrop\?maxWidth=720&quality=90&tag=t1/);
    assert.match(cards[2].querySelector('.genresSection-cardImage').style.backgroundImage, /Items\/ccc\/Images\/Primary/);
    assert.ok(cards[1].querySelector('.genresSection-cardImage').classList.contains('genresSection-cardImage-empty'));
    assert.equal(cards[0].getAttribute('href'), 'http://jellyfin.local:8096/GenresSection/Genre?id=action');
});

test('uses English texts for an English web client and can hide the counts', async () => {
    let home = createHome({ lang: 'en' });
    await settle();
    assert.equal(home.document.querySelector('.genresSection-cardCount').textContent, '12 movies · 1 series');

    home = createHome({ api: { data: Object.assign({}, SECTION_DATA, { ShowItemCount: false }) } });
    await settle();
    assert.equal(home.document.querySelector('.genresSection-cardCount'), null);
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

test('clicking a card opens the genre page and hands over the credentials', async () => {
    const { document, window, navigations } = createHome();
    await settle();

    const card = document.querySelector('.genresSection-card[data-genre-id="horreur"]');
    card.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));

    assert.deepEqual(navigations, ['http://jellyfin.local:8096/GenresSection/Genre?id=horreur']);
    const auth = JSON.parse(window.sessionStorage.getItem('genresSection.auth'));
    assert.equal(auth.token, 'token-123');
    assert.equal(auth.userId, 'user-1');
    assert.equal(auth.serverId, 'server-1');
    assert.equal(auth.returnUrl, 'http://jellyfin.local:8096/web/#/home');

    // Ctrl+click is left to the browser (new tab).
    const event = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    card.dispatchEvent(event);
    assert.equal(navigations.length, 1);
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
    assert.equal(document.querySelector('.genresSection-cardName').textContent, '<img src=x onerror="window.hacked=1">');
    assert.equal(window.hacked, undefined);
});

test('loading the script twice does not duplicate the section', async () => {
    const { document, window } = createHome();
    window.eval(require('./helpers').readResource('genres-section.js'));
    await settle();
    assert.equal(document.querySelectorAll('.genresSectionPlugin').length, 1);
});
