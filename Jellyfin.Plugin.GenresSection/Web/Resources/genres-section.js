/*
 * Genres Section - Jellyfin plugin
 * Adds a "Genres" section to the home page of the web client.
 *
 * The section is inserted in the home sections container (#indexPage #homeTab .sections). This container is
 * filled by the standard home page and also by the Home Screen Sections plugin, which re-renders it at will:
 * a MutationObserver re-inserts / re-positions the section whenever the container changes, so it works with
 * or without that plugin. Nothing of the web client is patched.
 */
(function (window, document) {
    'use strict';

    if (window.GenresSectionPlugin) {
        return;
    }

    var SECTION_CLASS = 'genresSectionPlugin';
    var CACHE_DURATION = 60 * 1000;
    var AUTH_STORAGE_KEY = 'genresSection.auth';

    var state = {
        cache: null,
        loading: null,
        scheduled: false,
        observer: null
    };

    function isFrench() {
        var lang = (document.documentElement.getAttribute('lang') || window.navigator.language || 'en').toLowerCase();
        return lang.indexOf('fr') === 0;
    }

    function plural(count, singular, pluralForm) {
        return count + ' ' + (count > 1 ? pluralForm : singular);
    }

    function formatCounts(card) {
        var parts = [];
        var fr = isFrench();
        if (card.MovieCount > 0) {
            parts.push(fr ? plural(card.MovieCount, 'film', 'films') : plural(card.MovieCount, 'movie', 'movies'));
        }
        if (card.SeriesCount > 0) {
            parts.push(fr ? plural(card.SeriesCount, 'série', 'séries') : plural(card.SeriesCount, 'series', 'series'));
        }
        return parts.join(' · ');
    }

    function getApiClient() {
        var api = window.ApiClient;
        if (!api || typeof api.getCurrentUserId !== 'function' || typeof api.getUrl !== 'function') {
            return null;
        }
        if (!api.getCurrentUserId()) {
            return null;
        }
        return api;
    }

    function getAccessToken(api) {
        if (typeof api.accessToken === 'function') {
            return api.accessToken();
        }
        return api._serverInfo && api._serverInfo.AccessToken;
    }

    function getServerId(api) {
        if (typeof api.serverId === 'function') {
            return api.serverId();
        }
        return api._serverInfo && api._serverInfo.Id;
    }

    /**
     * Finds the container of the home sections of the visible home page.
     */
    function findHomeContainer(root) {
        root = root || document;
        var pages = root.querySelectorAll('#indexPage, .homePage');
        for (var i = 0; i < pages.length; i++) {
            var page = pages[i];
            if (page.classList.contains('hide')) {
                continue;
            }
            var container = page.querySelector('#homeTab .sections')
                || page.querySelector('.homeSectionsContainer')
                || page.querySelector('.sections');
            if (container) {
                return container;
            }
        }
        return null;
    }

    /**
     * Whether an element of the container is a real, rendered home section (used to compute the position).
     */
    function isRealSection(element) {
        if (!element || element.nodeType !== 1 || element.classList.contains(SECTION_CLASS)) {
            return false;
        }
        if (element.id === 'hssLoadingIndicator' || element.classList.contains('hide')) {
            return false;
        }
        return element.classList.contains('verticalSection') && element.childElementCount > 0;
    }

    function hasRenderedSections(container) {
        for (var i = 0; i < container.children.length; i++) {
            if (isRealSection(container.children[i])) {
                return true;
            }
        }
        return false;
    }

    function readOrder(element) {
        var value = element.style && element.style.order;
        if (value === undefined || value === null || value === '') {
            return null;
        }
        var parsed = parseInt(value, 10);
        return isNaN(parsed) ? null : parsed;
    }

    /**
     * Puts the section at the wanted position. Home Screen Sections orders its sections with the CSS "order"
     * property of a flex container: in that case the section copies the order of the section it precedes.
     */
    function placeSection(container, section, position) {
        var others = [];
        var usesOrder = false;
        for (var i = 0; i < container.children.length; i++) {
            var child = container.children[i];
            if (isRealSection(child)) {
                var order = readOrder(child);
                if (order !== null) {
                    usesOrder = true;
                }
                others.push({ element: child, index: i, order: order === null ? 0 : order });
            }
        }

        if (usesOrder) {
            others.sort(function (a, b) {
                return (a.order - b.order) || (a.index - b.index);
            });
        }

        position = Math.max(0, position | 0);
        var target = position < others.length ? others[position] : null;

        if (usesOrder) {
            var wantedOrder;
            if (target) {
                wantedOrder = target.order;
            } else {
                wantedOrder = others.length ? others[others.length - 1].order : 0;
            }
            if (readOrder(section) !== wantedOrder) {
                section.style.order = String(wantedOrder);
            }
        } else if (section.style.order) {
            section.style.order = '';
        }

        if (target) {
            if (section.nextElementSibling !== target.element) {
                container.insertBefore(section, target.element);
            }
        } else {
            var last = others.length ? others[others.length - 1].element : null;
            if (last) {
                if (last.nextElementSibling !== section) {
                    container.insertBefore(section, last.nextElementSibling);
                }
            } else if (section.parentNode !== container) {
                container.appendChild(section);
            }
        }
    }

    function getImageUrl(api, image) {
        if (!image || !image.ItemId) {
            return null;
        }
        var options = { maxWidth: 720, quality: 90 };
        if (image.ImageTag) {
            options.tag = image.ImageTag;
        }
        return api.getUrl('Items/' + image.ItemId + '/Images/' + image.ImageType, options);
    }

    function getGenrePageUrl(api, card) {
        return api.getUrl('GenresSection/Genre', { id: card.Id });
    }

    function rememberAuth(api) {
        try {
            window.sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({
                token: getAccessToken(api),
                userId: api.getCurrentUserId(),
                serverId: getServerId(api),
                returnUrl: window.location.href
            }));
        } catch (e) {
            // Storage unavailable: the genre page falls back on the credentials of the web client.
        }
    }

    function createCard(api, card, showCount) {
        var link = document.createElement('a');
        link.className = 'genresSection-card';
        link.setAttribute('data-genre-id', card.Id);
        link.href = getGenrePageUrl(api, card);
        link.title = card.Name;

        var image = document.createElement('div');
        image.className = 'genresSection-cardImage';
        var url = getImageUrl(api, card.Image);
        if (url) {
            image.style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")';
        } else {
            image.classList.add('genresSection-cardImage-empty');
        }
        link.appendChild(image);

        var overlay = document.createElement('div');
        overlay.className = 'genresSection-cardOverlay';
        link.appendChild(overlay);

        var text = document.createElement('div');
        text.className = 'genresSection-cardText';
        var name = document.createElement('span');
        name.className = 'genresSection-cardName';
        name.textContent = card.Name;
        text.appendChild(name);
        if (showCount) {
            var counts = formatCounts(card);
            if (counts) {
                var count = document.createElement('span');
                count.className = 'genresSection-cardCount';
                count.textContent = counts;
                text.appendChild(count);
            }
        }
        link.appendChild(text);

        link.addEventListener('click', function (event) {
            if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) {
                return;
            }
            event.preventDefault();
            rememberAuth(api);
            window.GenresSectionPlugin.navigate(link.href);
        });

        return link;
    }

    function createScrollButton(direction, scroller) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'genresSection-scrollButton genresSection-scrollButton-' + direction;
        button.setAttribute('aria-label', direction === 'left' ? '<' : '>');
        button.innerHTML = '<span class="material-icons" aria-hidden="true">' + (direction === 'left' ? 'chevron_left' : 'chevron_right') + '</span>';
        button.addEventListener('click', function () {
            var amount = Math.max(200, scroller.clientWidth * 0.8);
            scroller.scrollBy({ left: direction === 'left' ? -amount : amount, behavior: 'smooth' });
        });
        return button;
    }

    /**
     * Builds the DOM of the section.
     */
    function renderSection(api, data) {
        var section = document.createElement('div');
        section.className = 'verticalSection ' + SECTION_CLASS;
        section.setAttribute('data-genres-section', 'true');

        var titleContainer = document.createElement('div');
        titleContainer.className = 'sectionTitleContainer sectionTitleContainer-cards padded-left';
        var title = document.createElement('h2');
        title.className = 'sectionTitle sectionTitle-cards';
        title.textContent = data.Title;
        titleContainer.appendChild(title);
        section.appendChild(titleContainer);

        var wrapper = document.createElement('div');
        wrapper.className = 'genresSection-wrapper';
        var scroller = document.createElement('div');
        scroller.className = 'genresSection-scroller padded-left padded-right';
        for (var i = 0; i < data.Genres.length; i++) {
            scroller.appendChild(createCard(api, data.Genres[i], data.ShowItemCount));
        }
        wrapper.appendChild(createScrollButton('left', scroller));
        wrapper.appendChild(scroller);
        wrapper.appendChild(createScrollButton('right', scroller));
        section.appendChild(wrapper);
        return section;
    }

    function fetchSection(api) {
        var userId = api.getCurrentUserId();
        var now = Date.now();
        if (state.cache && state.cache.userId === userId && now - state.cache.time < CACHE_DURATION) {
            return Promise.resolve(state.cache.data);
        }
        if (state.loading && state.loading.userId === userId) {
            return state.loading.promise;
        }
        var promise = api.getJSON(api.getUrl('GenresSection/Section')).then(function (data) {
            state.cache = { userId: userId, time: Date.now(), data: data };
            state.loading = null;
            return data;
        }, function (error) {
            state.loading = null;
            // Avoid hammering the server when the request fails.
            state.cache = { userId: userId, time: Date.now(), data: null };
            console.warn('[GenresSection] Unable to load the genres section', error);
            return null;
        });
        state.loading = { userId: userId, promise: promise };
        return promise;
    }

    function removeSections(root) {
        var existing = (root || document).querySelectorAll('.' + SECTION_CLASS);
        for (var i = 0; i < existing.length; i++) {
            existing[i].parentNode.removeChild(existing[i]);
        }
    }

    /**
     * Makes sure the section is present and well placed in the visible home page.
     */
    function ensureSection() {
        var api = getApiClient();
        var container = findHomeContainer(document);
        if (!api || !container || !hasRenderedSections(container)) {
            return Promise.resolve(false);
        }

        return fetchSection(api).then(function (data) {
            // The page may have changed while loading.
            var current = findHomeContainer(document);
            if (!current || !hasRenderedSections(current)) {
                return false;
            }
            var userId = api.getCurrentUserId();
            var section = current.querySelector(':scope > .' + SECTION_CLASS);
            if (!data || !data.Enabled || !data.Genres || !data.Genres.length) {
                if (section) {
                    section.parentNode.removeChild(section);
                }
                return false;
            }
            if (section && section.getAttribute('data-user-id') !== userId) {
                section.parentNode.removeChild(section);
                section = null;
            }
            if (!section) {
                // Only one section in the document.
                removeSections(document);
                section = renderSection(api, data);
                section.setAttribute('data-user-id', userId);
            }
            placeSection(current, section, data.Position);
            return true;
        });
    }

    function scheduleEnsure() {
        if (state.scheduled) {
            return;
        }
        state.scheduled = true;
        window.setTimeout(function () {
            state.scheduled = false;
            ensureSection().catch(function (error) {
                console.warn('[GenresSection] ', error);
            });
        }, 100);
    }

    function isOwnMutation(mutation) {
        var target = mutation.target;
        return target && target.closest && target.closest('.' + SECTION_CLASS) !== null;
    }

    function start() {
        if (!document.body) {
            document.addEventListener('DOMContentLoaded', start);
            return;
        }
        var MutationObserverImpl = window.MutationObserver || window.WebKitMutationObserver;
        if (MutationObserverImpl) {
            state.observer = new MutationObserverImpl(function (mutations) {
                for (var i = 0; i < mutations.length; i++) {
                    if (!isOwnMutation(mutations[i])) {
                        scheduleEnsure();
                        return;
                    }
                }
            });
            state.observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
        }
        document.addEventListener('viewshow', scheduleEnsure);
        window.addEventListener('hashchange', scheduleEnsure);
        window.addEventListener('popstate', scheduleEnsure);
        scheduleEnsure();
    }

    window.GenresSectionPlugin = {
        findHomeContainer: findHomeContainer,
        placeSection: placeSection,
        renderSection: renderSection,
        ensureSection: ensureSection,
        formatCounts: formatCounts,
        navigate: function (url) {
            window.location.href = url;
        },
        clearCache: function () {
            state.cache = null;
            state.loading = null;
        },
        stop: function () {
            if (state.observer) {
                state.observer.disconnect();
            }
        }
    };

    start();
})(window, document);
