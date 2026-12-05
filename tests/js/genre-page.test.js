'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM, readResource, createVirtualConsole } = require('./helpers');

const ITEMS = {
    Id: 'science-fiction',
    Name: 'Science-Fiction',
    MatchedGenres: ['Science Fiction', 'Sci-Fi & Fantasy'],
    IncludeMovies: true,
    IncludeSeries: true,
    Movies: [
        { Id: 'm1', Name: 'Alien', SortName: 'alien', Type: 'Movie', ServerId: 'srv', ProductionYear: 1979, CommunityRating: 8.5, DateCreated: '2024-01-01T00:00:00Z', ImageTags: { Primary: 'p1' }, UserData: { Played: true } },
        { Id: 'm2', Name: 'Dune', SortName: 'dune', Type: 'Movie', ServerId: 'srv', ProductionYear: 2021, CommunityRating: 7.9, DateCreated: '2025-06-01T00:00:00Z', ImageTags: {}, BackdropImageTags: ['b2'] },
        { Id: 'm3', Name: '<b>Bold</b>', SortName: 'bold', Type: 'Movie', ServerId: 'srv', ImageTags: {} }
    ],
    Series: [
        { Id: 's1', Name: 'The Expanse', SortName: 'expanse', Type: 'Series', ServerId: 'srv', ProductionYear: 2015, EndDate: '2022-01-14T00:00:00Z', Status: 'Ended', ImageTags: { Primary: 'p3' } }
    ]
};

function createPage(options) {
    options = options || {};
    const url = options.url || 'http://jellyfin.local:8096/GenresSection/Genre?id=science-fiction';
    const dom = new JSDOM(readResource('genre-page.html'), { url, runScripts: 'outside-only', virtualConsole: createVirtualConsole() });
    const window = dom.window;
    window.console.error = () => {};
    const requests = [];
    window.fetch = (requestUrl, init) => {
        requests.push({ url: requestUrl, init });
        const response = options.response || { status: 200, body: ITEMS };
        return Promise.resolve({
            status: response.status,
            ok: response.status >= 200 && response.status < 300,
            json: () => Promise.resolve(JSON.parse(JSON.stringify(response.body)))
        });
    };
    if (options.session !== null) {
        window.sessionStorage.setItem('genresSection.auth', JSON.stringify(options.session || { token: 'tok', userId: 'u1', serverId: 'srv', returnUrl: 'http://jellyfin.local:8096/web/#/home' }));
    }
    if (options.credentials) {
        window.localStorage.setItem('jellyfin_credentials', JSON.stringify(options.credentials));
    }
    Object.defineProperty(window.navigator, 'language', { value: options.language || 'fr-FR', configurable: true });
    window.GenresSectionGenrePageNoAutoStart = true;
    window.eval(readResource('genre-page.js'));
    const redirects = [];
    window.GenresSectionGenrePage.redirect = (target) => redirects.push(target);
    return { window, document: window.document, requests, redirects, page: window.GenresSectionGenrePage };
}

function names(section) {
    return Array.from(section.querySelectorAll('.gp-card-title')).map((e) => e.textContent);
}

test('movies and series are listed in two separate sections', async () => {
    const { document, page } = createPage();
    await page.load();

    assert.equal(document.getElementById('gp-title').textContent, 'Science-Fiction');
    assert.equal(document.title, 'Science-Fiction');

    const movies = document.getElementById('gp-movies');
    const series = document.getElementById('gp-series');
    assert.equal(movies.hidden, false);
    assert.equal(series.hidden, false);
    assert.equal(movies.querySelector('.gp-section-name').textContent, 'Films');
    assert.equal(movies.querySelector('.gp-section-count').textContent, '(3)');
    assert.equal(series.querySelector('.gp-section-name').textContent, 'Séries');
    assert.equal(series.querySelector('.gp-section-count').textContent, '(1)');

    assert.deepEqual(names(movies), ['Alien', '<b>Bold</b>', 'Dune']);
    assert.deepEqual(names(series), ['The Expanse']);
    assert.ok(Array.from(movies.querySelectorAll('.gp-card')).every((c) => c.getAttribute('data-item-type') === 'Movie'));
    assert.ok(Array.from(series.querySelectorAll('.gp-card')).every((c) => c.getAttribute('data-item-type') === 'Series'));

    // Quick links to both sections.
    assert.deepEqual(Array.from(document.querySelectorAll('#gp-jump a')).map((a) => a.textContent), ['Films (3)', 'Séries (1)']);
    assert.equal(document.getElementById('gp-toolbar').hidden, false);
});

test('cards link to the item page of the web client and show the poster', async () => {
    const { document, page } = createPage();
    await page.load();

    const alien = document.querySelector('.gp-card[data-item-id="m1"]');
    assert.equal(alien.getAttribute('href'), '/web/#/details?id=m1&serverId=srv');
    assert.match(alien.querySelector('.gp-card-image').style.backgroundImage, /\/Items\/m1\/Images\/Primary\?fillHeight=480&quality=90&tag=p1/);
    assert.ok(alien.querySelector('.gp-played'));
    assert.equal(alien.querySelector('.gp-card-subtitle').textContent, '1979 · ★ 8.5');

    const dune = document.querySelector('.gp-card[data-item-id="m2"]');
    assert.match(dune.querySelector('.gp-card-image').style.backgroundImage, /Images\/Backdrop/);

    const bold = document.querySelector('.gp-card[data-item-id="m3"]');
    assert.ok(bold.querySelector('.gp-card-image').classList.contains('gp-noimage'));
    assert.equal(bold.querySelector('b'), null);

    assert.equal(document.querySelector('.gp-card[data-item-id="s1"] .gp-card-subtitle').textContent, '2015 - 2022');
});

test('the API is called with the token of the user', async () => {
    const { requests, page } = createPage();
    await page.load();

    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, '/GenresSection/Genres/science-fiction/Items');
    assert.match(requests[0].init.headers.Authorization, /^MediaBrowser .*Token="tok"$/);
});

test('works behind a base URL', async () => {
    const { requests, document, page } = createPage({ url: 'http://host/jellyfin/GenresSection/Genre?id=science-fiction' });
    await page.load();

    assert.equal(requests[0].url, '/jellyfin/GenresSection/Genres/science-fiction/Items');
    assert.equal(document.querySelector('.gp-card').getAttribute('href').indexOf('/jellyfin/web/#/details'), 0);
    assert.equal(document.getElementById('gp-home').getAttribute('href'), '/jellyfin/web/#/home');
});

test('falls back on the credentials of the web client', async () => {
    const { requests, page } = createPage({
        session: null,
        credentials: { Servers: [
            { Id: 'old', AccessToken: 'old-token', UserId: 'u0', DateLastAccessed: 1 },
            { Id: 'srv', AccessToken: 'fresh-token', UserId: 'u1', DateLastAccessed: 99 },
            { Id: 'nologin' }
        ] }
    });
    await page.load();

    assert.match(requests[0].init.headers.Authorization, /Token="fresh-token"/);
});

test('without credentials the user is sent to the login page', async () => {
    const { requests, redirects, page } = createPage({ session: null });
    await page.load();

    assert.equal(requests.length, 0);
    assert.deepEqual(redirects, ['/web/#/login']);
});

test('an expired session is sent to the login page', async () => {
    const { redirects, window, page } = createPage({ response: { status: 401 } });
    await page.load();

    assert.deepEqual(redirects, ['/web/#/login']);
    assert.equal(window.sessionStorage.getItem('genresSection.auth'), null);
});

test('unknown genre and server errors show a message', async () => {
    let p = createPage({ response: { status: 404 } });
    await p.page.load();
    assert.equal(p.document.getElementById('gp-message').textContent, 'Ce genre n\'existe pas ou n\'est plus configuré.');

    p = createPage({ response: { status: 500 } });
    await p.page.load();
    assert.equal(p.document.getElementById('gp-message').textContent, 'Impossible de charger le contenu de ce genre.');

    p = createPage({ url: 'http://jellyfin.local:8096/GenresSection/Genre' });
    await p.page.load();
    assert.equal(p.requests.length, 0);
    assert.match(p.document.getElementById('gp-message').textContent, /n'existe pas/);
});

test('sorting re-renders both sections', async () => {
    const { document, window, page } = createPage();
    await page.load();

    const select = document.getElementById('gp-sort');
    select.value = 'year';
    select.dispatchEvent(new window.Event('change'));
    assert.deepEqual(names(document.getElementById('gp-movies')), ['Dune', 'Alien', '<b>Bold</b>']);

    select.value = 'added';
    select.dispatchEvent(new window.Event('change'));
    assert.deepEqual(names(document.getElementById('gp-movies')), ['Dune', 'Alien', '<b>Bold</b>']);

    select.value = 'rating';
    select.dispatchEvent(new window.Event('change'));
    assert.deepEqual(names(document.getElementById('gp-movies')), ['Alien', 'Dune', '<b>Bold</b>']);
});

test('a type excluded in the configuration is not shown, an empty one says so', async () => {
    const body = Object.assign({}, ITEMS, { IncludeSeries: false, Movies: [] });
    const { document, page } = createPage({ response: { status: 200, body } });
    await page.load();

    assert.equal(document.getElementById('gp-series').hidden, true);
    assert.equal(document.querySelector('#gp-movies .gp-empty').textContent, 'Aucun film de ce genre.');
    assert.deepEqual(Array.from(document.querySelectorAll('#gp-jump a')).map((a) => a.textContent), ['Films (0)']);
});

test('English texts for an English browser', async () => {
    const { document, page } = createPage({ language: 'en-US' });
    await page.load();
    assert.equal(document.querySelector('#gp-movies .gp-section-name').textContent, 'Movies');
    assert.equal(document.querySelector('#gp-series .gp-section-name').textContent, 'Series');
    assert.equal(document.getElementById('gp-sort-label').textContent, 'Sort by');
});

test('helpers', () => {
    const { page } = createPage();
    assert.equal(page.getBasePath('/GenresSection/Genre'), '');
    assert.equal(page.getBasePath('/media/jf/GenresSection/Genre'), '/media/jf');
    assert.equal(page.getBasePath('/genressection/genre/'), '');
    assert.equal(page.getAuth(null, null), null);
    const original = ITEMS.Movies.map((m) => m.Name);
    page.sortItems(ITEMS.Movies, 'year');
    assert.deepEqual(ITEMS.Movies.map((m) => m.Name), original, 'sorting must not modify the data');
});
