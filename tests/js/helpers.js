'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

// jsdom does not implement navigations: ignore its "not implemented" errors.
function createVirtualConsole() {
    const virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', (error) => {
        if (!/Not implemented: navigation/.test(error.message)) {
            console.error(error);
        }
    });
    return virtualConsole;
}

const RESOURCES = path.join(__dirname, '..', '..', 'Jellyfin.Plugin.GenresSection', 'Web', 'Resources');

function readResource(name) {
    return fs.readFileSync(path.join(RESOURCES, name), 'utf8');
}

function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Waits until the debounced update of the client script has run (100 ms debounce + promise). */
function settle() {
    return wait(180);
}

/**
 * Minimal stand-in for the jellyfin-apiclient ApiClient object exposed by the web client.
 */
function createApiClient(options) {
    const calls = [];
    const api = {
        calls,
        userId: options.userId === undefined ? 'user-1' : options.userId,
        data: options.data,
        fail: !!options.fail,
        getCurrentUserId() {
            return this.userId;
        },
        accessToken() {
            return 'token-123';
        },
        serverId() {
            return 'server-1';
        },
        getUrl(name, params) {
            const query = params ? '?' + new URLSearchParams(params).toString() : '';
            return 'http://jellyfin.local:8096/' + name + query;
        },
        getJSON(url) {
            calls.push(url);
            if (this.fail) {
                return Promise.reject(new Error('boom'));
            }
            return Promise.resolve(JSON.parse(JSON.stringify(typeof this.data === 'function' ? this.data() : this.data)));
        }
    };
    return api;
}

const VANILLA_HOME = `
<div class="skinHeader"></div>
<div id="indexPage" data-role="page" class="page homePage libraryPage">
  <div class="tabContent pageTabContent is-active" id="homeTab" data-index="0">
    <div class="sections homeSectionsContainer">
      <div class="verticalSection section0"><h2 class="sectionTitle sectionTitle-cards padded-left">Mes médias</h2></div>
      <div class="verticalSection section1"><h2 class="sectionTitle sectionTitle-cards padded-left">Reprendre</h2></div>
      <div class="verticalSection section2"></div>
      <div class="verticalSection section3"><h2 class="sectionTitle sectionTitle-cards padded-left">Derniers films</h2></div>
    </div>
  </div>
  <div class="tabContent pageTabContent" id="favoritesTab" data-index="1"><div class="sections"></div></div>
</div>`;

// What Home Screen Sections renders: sections ordered with the CSS "order" property, a spinner, a flex container.
const HSS_HOME = `
<div id="indexPage" data-role="page" class="page homePage libraryPage">
  <div class="tabContent pageTabContent is-active" id="homeTab" data-index="0">
    <div class="sections homeSectionsContainer" style="display:flex;flex-direction:column">
      <div id="hssLoadingIndicator" class="verticalSection" style="order: 2147000000;display:none;"><div class="docspinner"></div></div>
      <div data-page="1" style="order:2;" class="verticalSection LatestMovies section0"><div class="sectionTitleContainer sectionTitleContainer-cards padded-left"><h2 class="sectionTitle sectionTitle-cards">Latest movies</h2></div></div>
      <div data-page="1" style="order:0;" class="verticalSection MyMedia section1"><div class="sectionTitleContainer sectionTitleContainer-cards padded-left"><h2 class="sectionTitle sectionTitle-cards">My media</h2></div></div>
      <div data-page="1" style="order:1;" class="verticalSection ContinueWatching section2"><div class="sectionTitleContainer sectionTitleContainer-cards padded-left"><h2 class="sectionTitle sectionTitle-cards">Continue</h2></div></div>
      <div data-page="1" style="order:3;" class="verticalSection NextUp section3"><div class="sectionTitleContainer sectionTitleContainer-cards padded-left"><h2 class="sectionTitle sectionTitle-cards">Next up</h2></div></div>
    </div>
  </div>
</div>`;

const SECTION_DATA = {
    Enabled: true,
    Title: 'Genres',
    Position: 1,
    Genres: [
        { Id: 'action', Name: 'Action', MovieCount: 12, SeriesCount: 1, Image: { ItemId: 'aaa', ItemName: 'Die Hard', ImageType: 'Backdrop', ImageTag: 't1' }, MatchedGenres: ['Action'] },
        { Id: 'horreur', Name: 'Horreur', MovieCount: 1, SeriesCount: 0, Image: null, MatchedGenres: ['Horror'] },
        { Id: 'science-fiction', Name: 'Science-Fiction', MovieCount: 0, SeriesCount: 3, Image: { ItemId: 'ccc', ItemName: 'The Expanse', ImageType: 'Primary', ImageTag: null }, MatchedGenres: ['Sci-Fi & Fantasy'] }
    ]
};

/**
 * Creates a web client page with the client script loaded.
 */
/**
 * Imitation of the "emby-scroller" custom element of jellyfin-web: when connected it marks itself, adds its scroll
 * buttons before itself and marks its parent; like the real one, it adds its buttons again when it is moved.
 */
function defineEmbyScroller(window) {
    window.scrollerConnections = 0;
    class EmbyScroller extends window.HTMLDivElement {
        connectedCallback() {
            window.scrollerConnections++;
            this.classList.add('emby-scroller');
            const buttons = window.document.createElement('div');
            buttons.setAttribute('is', 'emby-scrollbuttons');
            buttons.className = 'emby-scrollbuttons padded-right';
            this.parentNode.insertBefore(buttons, this);
            this.parentNode.classList.add('emby-scroller-container');
        }
    }
    window.customElements.define('emby-scroller', EmbyScroller, { extends: 'div' });
}

function createHome(options) {
    options = options || {};
    const dom = new JSDOM(`<!DOCTYPE html><html lang="${options.lang || 'fr'}" class="${options.layout ? 'layout-' + options.layout : ''}"><head></head><body>${options.body || VANILLA_HOME}</body></html>`, {
        url: 'http://jellyfin.local:8096/web/#/home',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
        virtualConsole: createVirtualConsole()
    });
    const window = dom.window;
    window.console.warn = () => {};
    if (options.embyScroller) {
        defineEmbyScroller(window);
    }
    if (options.api !== null) {
        window.ApiClient = createApiClient(Object.assign({ data: SECTION_DATA }, options.api || {}));
    }
    window.eval(readResource('genres-section.js'));
    return { dom, window, document: window.document, api: window.ApiClient };
}

function sectionTitles(container) {
    return Array.from(container.children)
        .filter((el) => el.style.display !== 'none' && (el.classList.contains('genresSectionPlugin') || el.querySelector('h2')))
        .map((el) => ({ el, order: el.style.order === '' ? 0 : parseInt(el.style.order, 10) }))
        .map((x, index) => Object.assign(x, { index }))
        .sort((a, b) => (a.order - b.order) || (a.index - b.index))
        .map((x) => (x.el.classList.contains('genresSectionPlugin') ? '[GENRES]' : x.el.querySelector('h2').textContent));
}

module.exports = { createVirtualConsole, readResource, wait, settle, createApiClient, createHome, sectionTitles, VANILLA_HOME, HSS_HOME, SECTION_DATA, JSDOM };
