'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM, readResource, createVirtualConsole, wait } = require('./helpers');

const ITEMS = {
    Id: 'science-fiction',
    Name: 'Science-Fiction',
    MatchedGenres: ['Science Fiction', 'Sci-Fi & Fantasy'],
    IncludeMovies: true,
    IncludeSeries: true,
    Movies: [
        { Id: 'm1', Name: 'Alien', SortName: 'alien', Type: 'Movie', ServerId: 'srv', ProductionYear: 1979, CommunityRating: 8.5, DateCreated: '2024-01-01T00:00:00Z', ImageTags: { Primary: 'p1' }, UserData: { Played: true } },
        { Id: 'm2', Name: 'Dune', SortName: 'dune', Type: 'Movie', ServerId: 'srv', ProductionYear: 2021, CommunityRating: 7.9, DateCreated: '2025-06-01T00:00:00Z', ImageTags: {}, BackdropImageTags: ['b2'] },
        { Id: 'm3', Name: '<img src=x onerror="window.hacked=1">', SortName: 'bold', Type: 'Movie', ImageTags: {} }
    ],
    Series: [
        { Id: 's1', Name: 'The Expanse', SortName: 'expanse', Type: 'Series', ServerId: 'srv', ProductionYear: 2015, EndDate: '2022-01-14T00:00:00Z', Status: 'Ended', ImageTags: { Primary: 'p3' }, UserData: { UnplayedItemCount: 4 } }
    ]
};

// What the web client renders for a route it does not know (FallbackRoute): a "page not found" page in its layout.
const FALLBACK_PAGE = `
<div class="skinHeader"><h3 class="pageTitle">Page introuvable</h3></div>
<div class="mainDrawer"></div>
<div id="reactRoot">
  <div id="fallbackPage" data-role="page" class="page mainAnimatedPage libraryPage" data-title="Page introuvable" data-backbutton="true">
    <div class="padded-left padded-right"><h1>Page introuvable</h1><p>La page demandée est introuvable.</p><a class="button-link" href="#/home">Accueil</a></div>
  </div>
</div>`;

function createApiClient(response) {
    const calls = [];
    return {
        calls,
        response,
        getCurrentUserId: () => 'user-1',
        serverId: () => 'server-1',
        getUrl(name, params) {
            const query = params ? '?' + new URLSearchParams(params).toString() : '';
            return 'http://jellyfin.local:8096/' + name + query;
        },
        getJSON(url) {
            calls.push(url);
            const r = typeof this.response === 'function' ? this.response(url) : this.response;
            if (r instanceof Error || (r && r.status)) {
                return Promise.reject(r);
            }
            return Promise.resolve(JSON.parse(JSON.stringify(r)));
        }
    };
}

function createPage(options) {
    options = options || {};
    const dom = new JSDOM(`<!DOCTYPE html><html lang="${options.lang || 'fr'}" class="${options.layout ? 'layout-' + options.layout : ''}"><head></head><body>${options.body === undefined ? FALLBACK_PAGE : options.body}</body></html>`, {
        url: 'http://jellyfin.local:8096/web/' + (options.hash === undefined ? '#/genressection?genre=science-fiction' : options.hash),
        runScripts: 'outside-only',
        pretendToBeVisual: true,
        virtualConsole: createVirtualConsole()
    });
    const window = dom.window;
    window.console.error = () => {};
    window.console.warn = () => {};
    window.ApiClient = createApiClient(options.response === undefined ? ITEMS : options.response);
    // client.js: the home section script, then the genre page script.
    window.eval(readResource('genres-section.js'));
    window.eval(readResource('genre-view.js'));
    return { window, document: window.document, api: window.ApiClient, view: window.GenresSectionGenreView };
}

function cardNames(section) {
    return Array.from(section.querySelectorAll('.card')).map((card) => card.querySelector('.cardText-first').textContent);
}

test('the genre is shown in the page of the web client, in place of its "page not found" content', async () => {
    const { document, api } = createPage();
    await wait(20);

    const page = document.getElementById('fallbackPage');
    assert.ok(page.classList.contains('genresSectionPage'));
    // A page without tabs: no room left at the top for a row of tabs (web client, ElegantFin...).
    assert.ok(page.classList.contains('noSecondaryNavPage'));
    // The page of the web client is kept (header, back button, transitions): only its content is replaced.
    assert.equal(page.getAttribute('data-role'), 'page');
    assert.equal(page.getAttribute('data-title'), 'Science-Fiction');
    assert.equal(document.title, 'Science-Fiction');
    assert.equal(page.querySelectorAll(':scope > .genresSectionView').length, 1);
    assert.deepEqual(api.calls, ['http://jellyfin.local:8096/GenresSection/Genres/science-fiction/Items']);

    // The "page not found" content is hidden with the "hide" class of the web client: no style of the plugin.
    const others = Array.from(page.children).filter((el) => !el.classList.contains('genresSectionView'));
    assert.equal(others.length, 1);
    for (const el of others) {
        assert.ok(el.classList.contains('hide'));
    }
    assert.throws(() => readResource('genre-view.css'), /ENOENT/);
    assert.equal(document.querySelector('style, link[rel=stylesheet]'), null);
    // Header laid out with the utility classes of the web client.
    assert.ok(page.querySelector('.genresSectionView-header.flex.flex-wrap-wrap.align-items-center.justify-content-space-between.padded-left.padded-right.padded-top'));
});

test('movies and series are listed in two sections made of the components of the web client', async () => {
    const { document } = createPage();
    await wait(20);

    const view = document.querySelector('.genresSectionView');
    assert.ok(view.classList.contains('padded-bottom-page'));
    const sections = Array.from(view.querySelectorAll('.verticalSection'));
    assert.equal(sections.length, 2);
    for (const section of sections) {
        assert.ok(!section.classList.contains('hide'));
        assert.ok(section.querySelector(':scope > .sectionTitleContainer.sectionTitleContainer-cards.padded-left:first-child > a.sectionTitleTextButton > h2.sectionTitle.sectionTitle-cards'));
        assert.equal(section.querySelector('.sectionTitleTextButton').hasAttribute('href'), false);
        const container = section.querySelector('.itemsContainer');
        assert.equal(container.getAttribute('is'), 'emby-itemscontainer');
        assert.ok(container.classList.contains('vertical-wrap'));
        assert.ok(container.classList.contains('padded-left'));
        assert.equal(container.getAttribute('data-multiselect'), 'false');
    }
    assert.deepEqual(sections.map((s) => s.querySelector('.sectionTitle').textContent), ['Films', 'Séries']);
    assert.deepEqual(cardNames(sections[0]), ['Alien', '<img src=x onerror="window.hacked=1">', 'Dune']);
    assert.deepEqual(cardNames(sections[1]), ['The Expanse']);
    assert.equal(document.querySelector('.genresSectionView-title').textContent, 'Science-Fiction');
});

test('the cards have the markup of the cards of the libraries', async () => {
    const { document, window } = createPage();
    await wait(20);

    const alien = document.querySelector('.card[data-id="m1"]');
    assert.equal(alien.className, 'card portraitCard card-hoverable card-withuserdata genresSectionView-card');
    assert.equal(alien.getAttribute('data-type'), 'Movie');
    assert.ok(alien.querySelector(':scope > .cardBox.cardBox-bottompadded > .cardScalable > .cardPadder.cardPadder-portrait'));
    const image = alien.querySelector('.cardScalable > a.cardImageContainer.coveredImage.cardContent');
    assert.equal(image.getAttribute('href'), '#/details?id=m1&serverId=srv');
    assert.equal(image.href, 'http://jellyfin.local:8096/web/#/details?id=m1&serverId=srv');
    assert.match(image.style.backgroundImage, /Items\/m1\/Images\/Primary\?fillHeight=446&fillWidth=297&quality=96&tag=p1/);
    assert.ok(image.querySelector('.cardIndicators > .playedIndicator.indicator > .material-icons.indicatorIcon.check'));
    const title = alien.querySelector('.cardBox > .cardText.cardTextCentered.cardText-first > bdi > a.textActionButton');
    assert.equal(title.textContent, 'Alien');
    assert.equal(title.getAttribute('href'), '#/details?id=m1&serverId=srv');
    assert.equal(alien.querySelector('.cardText-secondary').textContent, '1979');

    // Without poster: the backdrop, cropped like the web client does.
    assert.match(document.querySelector('.card[data-id="m2"] .cardImageContainer').style.backgroundImage, /Images\/Backdrop\?.*tag=b2/);
    // Without image: the default background and icon of the web client; server of the api client.
    const noImage = document.querySelector('.card[data-id="m3"] .cardImageContainer');
    assert.equal(noImage.style.backgroundImage, '');
    assert.ok(noImage.classList.contains('defaultCardBackground'));
    assert.ok(noImage.querySelector('.cardImageIcon.material-icons.movie'));
    assert.equal(noImage.getAttribute('href'), '#/details?id=m3&serverId=server-1');
    assert.equal(window.hacked, undefined);

    const series = document.querySelector('.card[data-id="s1"]');
    assert.equal(series.querySelector('.cardText-secondary').textContent, '2015 - 2022');
    assert.equal(series.querySelector('.countIndicator.indicator').textContent, '4');
});

test('the sort uses the select of the web client and is remembered', async () => {
    const { document, window } = createPage();
    await wait(20);

    const toolbar = document.querySelector('.genresSectionView-toolbar');
    assert.ok(!toolbar.classList.contains('hide'));
    const select = toolbar.querySelector('.selectContainer > select');
    assert.equal(select.getAttribute('is'), 'emby-select');
    assert.ok(select.classList.contains('emby-select-withcolor'));
    assert.equal(select.getAttribute('label'), 'Trier par');
    assert.deepEqual(Array.from(select.options).map((o) => o.textContent), ['Nom', 'Année', 'Note', 'Date d\'ajout']);

    select.value = 'year';
    select.dispatchEvent(new window.Event('change'));
    const movies = document.querySelector('.genresSectionView-movies');
    assert.deepEqual(cardNames(movies), ['Dune', 'Alien', '<img src=x onerror="window.hacked=1">']);
    assert.equal(window.localStorage.getItem('genresSection.sort'), 'year');

    select.value = 'rating';
    select.dispatchEvent(new window.Event('change'));
    assert.deepEqual(cardNames(movies).slice(0, 2), ['Alien', 'Dune']);

    select.value = 'added';
    select.dispatchEvent(new window.Event('change'));
    assert.deepEqual(cardNames(movies).slice(0, 2), ['Dune', 'Alien']);

    // Another genre opens with the same sort.
    window.ApiClient.response = Object.assign({}, ITEMS, { Id: 'western' });
    window.location.hash = '#/genressection?genre=western';
    await wait(20);
    assert.equal(document.querySelector('.genresSectionView-sortSelect').value, 'added');
});

test('a genre without series or without movies', async () => {
    let p = createPage({ response: Object.assign({}, ITEMS, { Series: [] }) });
    await wait(20);
    assert.equal(p.document.querySelector('.genresSectionView-series .genresSectionView-empty').textContent, 'Aucune série de ce genre.');
    assert.ok(p.document.querySelector('.genresSectionView-series .genresSectionView-empty').classList.contains('fieldDescription'));
    assert.equal(p.document.querySelectorAll('.genresSectionView-series .card').length, 0);

    p = createPage({ response: Object.assign({}, ITEMS, { IncludeMovies: false, Movies: [] }) });
    await wait(20);
    assert.ok(p.document.querySelector('.genresSectionView-movies').classList.contains('hide'));
    assert.ok(!p.document.querySelector('.genresSectionView-series').classList.contains('hide'));
});

test('unknown genre, missing id and errors show the message of the web client', async () => {
    let p = createPage({ response: { status: 404 } });
    await wait(20);
    let message = p.document.querySelector('.genresSectionView-message');
    assert.ok(message.classList.contains('noItemsMessage'));
    assert.ok(message.classList.contains('centerMessage'));
    assert.ok(!message.classList.contains('hide'));
    assert.equal(message.querySelector('h1').textContent, 'Rien ici.');
    assert.equal(message.querySelector('p').textContent, 'Ce genre n\'existe pas ou n\'est plus configuré.');
    assert.ok(p.document.querySelector('.genresSectionView-toolbar').classList.contains('hide'));
    assert.equal(p.document.querySelectorAll('.genresSectionView .verticalSection:not(.hide)').length, 0);

    p = createPage({ hash: '#/genressection' });
    await wait(20);
    assert.equal(p.api.calls.length, 0);
    assert.equal(p.document.querySelector('.genresSectionView-message p').textContent, 'Ce genre n\'existe pas ou n\'est plus configuré.');

    p = createPage({ response: new Error('boom'), lang: 'en' });
    await wait(20);
    message = p.document.querySelector('.genresSectionView-message');
    assert.equal(message.querySelector('h1').textContent, 'Nothing here.');
    assert.equal(message.querySelector('p').textContent, 'Unable to load the content of this genre.');
});

test('the page is filled as soon as the web client renders it, without waiting', async () => {
    const { document, window, api } = createPage({ body: '<div id="reactRoot"></div>', hash: '#/home' });
    await wait(20);
    assert.equal(api.calls.length, 0);

    window.location.hash = '#/genressection?genre=science-fiction';
    await wait(5);

    // The router renders the page: it is filled and its "page not found" content hidden in the same task (mutation
    // observer), so the browser never paints that content.
    document.getElementById('reactRoot').innerHTML = FALLBACK_PAGE;
    await Promise.resolve();
    assert.ok(document.querySelector('#fallbackPage > .genresSectionView'));
    assert.ok(document.querySelector('#fallbackPage > .padded-left').classList.contains('hide'));
    await wait(20);
    assert.equal(document.querySelectorAll('.genresSectionView .card').length, 4);
    assert.equal(api.calls.length, 1);

    // Mutations of the page do not load it again.
    document.querySelector('#fallbackPage').appendChild(document.createElement('div'));
    window.document.dispatchEvent(new window.Event('viewshow'));
    await wait(20);
    assert.equal(api.calls.length, 1);
    assert.equal(document.querySelectorAll('.genresSectionView').length, 1);

    // The content added later by the web client is hidden too.
    assert.ok(document.querySelector('#fallbackPage > div:last-child').classList.contains('hide'));
});

test('another genre in the same page replaces the previous one, and a late answer is ignored', async () => {
    let resolveFirst;
    const { document, window, api } = createPage({ response: () => ITEMS });
    await wait(20);
    assert.equal(document.querySelectorAll('.genresSectionView .card').length, 4);

    api.getJSON = function (url) {
        api.calls.push(url);
        if (url.indexOf('/slow/') >= 0) {
            return new Promise((resolve) => {
                resolveFirst = resolve;
            });
        }
        return Promise.resolve(Object.assign({}, ITEMS, { Id: 'western', Name: 'Western', Movies: [ITEMS.Movies[0]], Series: [] }));
    };
    window.location.hash = '#/genressection?genre=slow';
    await wait(5);
    window.location.hash = '#/genressection?genre=western';
    await wait(20);
    resolveFirst(ITEMS);
    await wait(20);

    const views = document.querySelectorAll('.genresSectionView');
    assert.equal(views.length, 1);
    assert.equal(views[0].getAttribute('data-genre-id'), 'western');
    assert.equal(document.querySelector('.genresSectionView-title').textContent, 'Western');
    assert.deepEqual(cardNames(document.querySelector('.genresSectionView-movies')), ['Alien']);
});

test('the title goes in the header of the web client when it shows one', async () => {
    const { document, window } = createPage();
    // jsdom has no layout: the header title is made visible for this test.
    const header = document.querySelector('.skinHeader .pageTitle');
    Object.defineProperty(header, 'offsetParent', { get: () => document.body });
    header.getClientRects = () => [{ width: 10, height: 10 }];
    window.ApiClient.response = Object.assign({}, ITEMS, { Id: 'western', Name: 'Western' });
    window.location.hash = '#/genressection?genre=western';
    await wait(20);

    assert.equal(header.textContent, 'Western');
    assert.ok(document.querySelector('.genresSectionView-title').classList.contains('hide'));
});

test('the posters open the items through the router of the web client', async () => {
    const { document, window } = createPage();
    const shown = [];
    window.Emby = { Page: { show: (path) => { shown.push(path); return Promise.resolve(); } } };
    await wait(20);

    for (const selector of ['.card[data-id="m1"] a.cardImageContainer', '.card[data-id="s1"] .cardText-first a']) {
        const event = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
        document.querySelector(selector).dispatchEvent(event);
        assert.equal(event.defaultPrevented, true);
    }
    assert.deepEqual(shown, ['#/details?id=m1&serverId=srv', '#/details?id=s1&serverId=srv']);

    const middle = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 1 });
    document.querySelector('.card[data-id="m2"] a.cardImageContainer').dispatchEvent(middle);
    assert.equal(middle.defaultPrevented, false);
    assert.equal(shown.length, 2);
});

test('the genre is removed from the page when the web client shows another unknown route in it', async () => {
    const { document, window } = createPage();
    await wait(20);
    const page = document.getElementById('fallbackPage');
    assert.ok(page.querySelector('.genresSectionView'));

    window.location.hash = '#/unknown';
    await wait(5);
    // Until the router has rendered the new route, the page keeps the genre (no "page not found" flash).
    assert.ok(page.classList.contains('genresSectionPage'));
    await wait(600);
    assert.equal(page.querySelector('.genresSectionView'), null);
    assert.ok(!page.classList.contains('genresSectionPage'));
    assert.ok(!page.classList.contains('noSecondaryNavPage'));
    // Its own content is shown again.
    assert.ok(!page.querySelector(':scope > .padded-left').classList.contains('hide'));
});

test('TV layout: the cards are focusable buttons that the web client highlights, the first one gets the focus', async () => {
    const { document, window } = createPage({ layout: 'tv' });
    const shown = [];
    window.Emby = { Page: { show: (path) => { shown.push(path); return Promise.resolve(); } } };
    await wait(20);

    const card = document.querySelector('.card[data-id="m1"]');
    assert.equal(card.tagName, 'BUTTON');
    assert.equal(card.type, 'button');
    for (const name of ['card', 'portraitCard', 'card-hoverable', 'show-focus', 'show-animation', 'itemAction']) {
        assert.ok(card.classList.contains(name), name);
    }
    assert.equal(card.getAttribute('data-action'), 'link');
    assert.equal(card.getAttribute('data-serverid'), 'srv');
    assert.equal(card.getAttribute('data-isfolder'), 'false');
    assert.equal(document.querySelector('.card[data-id="s1"]').getAttribute('data-isfolder'), 'true');
    // No link nor other focusable element inside the button, like the cards of the web client.
    assert.equal(card.querySelectorAll('a, button').length, 0);
    assert.equal(card.querySelector('.cardImageContainer').tagName, 'DIV');
    assert.equal(card.querySelector('.cardText-first').textContent, 'Alien');
    assert.equal(card.querySelector('.cardOverlayContainer'), null);
    // The remote starts on the first card.
    assert.equal(document.activeElement, document.querySelector('.genresSectionView-movies .card'));

    // OK on the remote (click): opened through the router when the item container of the web client did not.
    card.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    assert.deepEqual(shown, ['#/details?id=m1&serverId=srv']);
});

test('desktop layout: the cards show the buttons of the web client when the mouse is over them', async () => {
    const { document, window } = createPage({ layout: 'desktop' });
    const shown = [];
    window.Emby = { Page: { show: (path) => { shown.push(path); return Promise.resolve(); } } };
    await wait(20);

    const card = document.querySelector('.card[data-id="m1"]');
    assert.equal(card.tagName, 'DIV');
    assert.ok(card.classList.contains('card-hoverable'));
    const overlay = card.querySelector('.cardScalable > .cardOverlayContainer.itemAction');
    assert.equal(overlay.getAttribute('data-action'), 'link');
    const buttons = Array.from(overlay.querySelectorAll('button'));
    assert.deepEqual(buttons.map((b) => [b.getAttribute('is'), b.getAttribute('data-action')]), [
        ['paper-icon-button-light', 'resume'],
        ['emby-playstatebutton', 'none'],
        ['emby-ratingbutton', 'none'],
        ['paper-icon-button-light', 'menu']
    ]);
    assert.ok(buttons[0].classList.contains('cardOverlayFab-primary'));
    assert.equal(buttons[0].title, 'Lire');
    assert.equal(buttons[1].getAttribute('data-played'), 'true');
    assert.equal(buttons[1].getAttribute('data-id'), 'm1');
    assert.equal(buttons[2].getAttribute('data-isfavorite'), 'false');
    for (const b of buttons) {
        assert.ok(b.classList.contains('cardOverlayButton-hover'));
    }
    // The image and the title are items actions of the web client.
    assert.equal(card.querySelector('a.cardImageContainer').getAttribute('data-action'), 'link');
    assert.ok(card.querySelector('a.cardImageContainer').classList.contains('itemAction'));

    // A click on the overlay (outside its buttons) opens the item; a click on a button does not.
    overlay.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    buttons[3].dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    assert.deepEqual(shown, ['#/details?id=m1&serverId=srv']);

    // No hover menu in the mobile layout (touch), like the web client.
    const mobile = createPage({ layout: 'mobile' });
    await wait(20);
    assert.equal(mobile.document.querySelector('.cardOverlayContainer'), null);
});

test('route and helpers', () => {
    const { view } = createPage({ body: '', hash: '#/home' });
    assert.equal(view.getGenreId('#/genressection?genre=a%20b'), 'a b');
    assert.equal(view.getGenreId('#!/genressection?genre=x&serverId=y'), 'x');
    assert.equal(view.getGenreId('#/GenresSection/?genre=x'), 'x');
    assert.equal(view.getGenreId('#/genressection'), '');
    // "id" is read by the web client as the id of an item: not used.
    assert.equal(view.getGenreId('#/genressection?id=x'), '');
    assert.equal(view.getGenreId('#/home'), null);
    assert.equal(view.getGenreId('#/genressectionx?id=1'), null);
    assert.equal(view.getGenreId(''), null);
    assert.equal(view.getPageUrl('a b&c'), '#/genressection?genre=a%20b%26c');
    assert.equal(view.getYears({ Type: 'Series', ProductionYear: 2020, Status: 'Continuing' }), '2020 - …');
    assert.equal(view.getYears({ Type: 'Movie' }), '');
    assert.equal(view.getDetailsUrl({ Id: 'i' }), '#/details?id=i');
});
