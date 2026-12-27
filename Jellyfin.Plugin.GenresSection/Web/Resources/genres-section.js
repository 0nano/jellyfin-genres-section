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

    var state = {
        cache: null,
        loading: null,
        scheduled: false,
        refreshRequested: false,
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
     * Computes where the section goes: before the section currently at the wanted position, otherwise after the last
     * section. Home Screen Sections orders its sections with the CSS "order" property of a flex container: in that
     * case the section copies the order of the section it precedes.
     */
    function computePlacement(container, section, position) {
        var others = [];
        var usesOrder = false;
        for (var i = 0; i < container.children.length; i++) {
            var child = container.children[i];
            if (child !== section && isRealSection(child)) {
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
        var last = others.length ? others[others.length - 1] : null;
        var placement = { before: null, after: null, order: null };
        if (target) {
            placement.before = target.element;
        } else if (last) {
            placement.after = last.element;
        }
        if (usesOrder) {
            placement.order = target ? target.order : (last ? last.order : 0);
        }
        return placement;
    }

    /**
     * Whether the section is already in the container at the place computed by computePlacement.
     */
    function isPlaced(container, section, placement) {
        if (section.parentNode !== container) {
            return false;
        }
        if (placement.before) {
            return section.nextElementSibling === placement.before;
        }
        if (placement.after) {
            return placement.after.nextElementSibling === section;
        }
        return true;
    }

    /**
     * Puts the section at the wanted position. The CSS order (Home Screen Sections) is updated in place; the element is
     * only inserted or moved when it is not at the right place. Returns true when the element was inserted or moved.
     *
     * Note: once connected, the section holds an "emby-scroller" of the web client, which does not support being moved
     * (it would add its scroll buttons again): ensureSection replaces a misplaced section instead of moving it.
     */
    function placeSection(container, section, position) {
        var placement = computePlacement(container, section, position);
        if (placement.order === null) {
            if (section.style.order) {
                section.style.order = '';
            }
        } else if (readOrder(section) !== placement.order) {
            section.style.order = String(placement.order);
        }

        if (isPlaced(container, section, placement)) {
            return false;
        }
        if (placement.before) {
            container.insertBefore(section, placement.before);
        } else if (placement.after) {
            container.insertBefore(section, placement.after.nextElementSibling);
        } else {
            container.appendChild(section);
        }
        return true;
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

    /**
     * The genre page is a page of the web client (genre-view.js): a route of its hash router, like the links of the
     * other cards.
     */
    function getGenrePageUrl(card) {
        return '#/genressection?genre=' + encodeURIComponent(card.Id);
    }

    /**
     * TV layout of the web client (remote / arrow keys): its cards are then buttons that take the focus, and the focus
     * is shown by the web client and the themes (zoom "show-animation", border "show-focus").
     */
    function isTvLayout() {
        return document.documentElement.classList.contains('layout-tv');
    }

    /**
     * Opens a route of the web client like its own cards do: through its router (appRouter, window.Emby.Page), so that
     * the history and the back button of the apps (iOS, Android...) work as on the other pages. Returns false when the
     * click is left to the browser (modified click, no router).
     */
    function openRoute(event, url) {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
            return false;
        }
        var router = window.Emby && window.Emby.Page;
        if (!router || typeof router.show !== 'function') {
            return false;
        }
        event.preventDefault();
        Promise.resolve(router.show(url)).catch(function (error) {
            console.error('[GenresSection]', error);
        });
        return true;
    }

    /**
     * Builds a card with the markup and classes of the cards of the web client (cardBuilder): "overflowBackdropCard"
     * cards have the size of the other 16:9 cards of the home page (My media, Continue watching...), whatever the
     * screen size, and get the same hover and focus effects.
     *
     * The name of the genre is written in large in the middle of the image ("cardDefaultText" of the web client): it
     * stays when the image is missing or fails to load, on the default card background.
     */
    function createCard(api, card) {
        var tv = isTvLayout();
        var pageUrl = getGenrePageUrl(card);
        var counts = formatCounts(card);
        var label = counts ? card.Name + ' (' + counts + ')' : card.Name;
        // Same element as the cards of the web client: a focusable button in the TV layout, otherwise a block holding
        // a link.
        var element = document.createElement(tv ? 'button' : 'div');
        element.className = 'card overflowBackdropCard card-hoverable genresSection-card' + (tv ? ' show-focus show-animation' : '');
        element.setAttribute('data-genre-id', card.Id);
        if (tv) {
            element.type = 'button';
            element.title = label;
            element.setAttribute('aria-label', label);
            element.setAttribute('data-href', pageUrl);
        }

        var box = document.createElement('div');
        box.className = 'cardBox cardBox-bottompadded';
        element.appendChild(box);

        var scalable = document.createElement('div');
        scalable.className = 'cardScalable';
        box.appendChild(scalable);

        var padder = document.createElement('div');
        padder.className = 'cardPadder cardPadder-overflowBackdrop';
        scalable.appendChild(padder);

        var url = getImageUrl(api, card.Image);
        var link = document.createElement(tv ? 'div' : 'a');
        // Classes of the web client only:
        // - "coveredImage coveredImage-contain": the image is shown whole (4:3 backdrop, poster...), neither cropped nor
        //   zoomed;
        // - "defaultCardBackground": the default background of the web client, around the image and alone when there
        //   is no image or it fails to load.
        link.className = 'cardImageContainer coveredImage coveredImage-contain cardContent defaultCardBackground defaultCardBackground'
            + ((hashCode(card.Id) % 5) + 1);
        if (!tv) {
            link.href = pageUrl;
            link.title = label;
            link.setAttribute('aria-label', label);
        }
        if (url) {
            // Like the images that the server draws for the libraries ("My media" cards, StripCollageBuilder of
            // Jellyfin): the picture under a black veil (alpha 0x78), the name written over it.
            link.style.backgroundImage = 'linear-gradient(rgba(0, 0, 0, 0.47), rgba(0, 0, 0, 0.47)), url("' + url.replace(/"/g, '%22') + '")';
        }
        // The name of the genre written in large in the middle of the image, like the name of the libraries on the
        // "My media" cards, with the "cardDefaultText" of the web client (bold, centered). Part of the page: shown even
        // when the image is missing or fails to load.
        var title = document.createElement('div');
        title.className = 'cardText cardDefaultText';
        var titleBdi = document.createElement('bdi');
        titleBdi.textContent = card.Name;
        title.appendChild(titleBdi);
        link.appendChild(title);
        scalable.appendChild(link);

        if (tv) {
            element.addEventListener('click', function (event) {
                if (!openRoute(event, pageUrl) && !event.defaultPrevented) {
                    window.location.hash = pageUrl.substring(1);
                }
            });
        } else {
            link.addEventListener('click', function (event) {
                openRoute(event, pageUrl);
            });
        }
        return element;
    }

    function hashCode(value) {
        var hash = 0;
        value = String(value || '');
        for (var i = 0; i < value.length; i++) {
            hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0;
        }
        return Math.abs(hash);
    }

    /**
     * Builds the DOM of the section, like the sections of the home page: title, then an "emby-scroller" holding an
     * "emby-itemscontainer" (itemsContainer scrollSlider) of cards. They are created by the HTML parser so that the web
     * client upgrades them (custom elements): the scroller adds its own scroll buttons, and the home page can pause and
     * resume the items container like those of its own sections. The genre cards are not library items: the context
     * menu and the multi-selection of the items container are disabled. Without the custom elements, the CSS falls
     * back on a native horizontal scroll.
     */
    /**
     * How the home page titles its sections without a "more" link, so that the title of the section has the same
     * markup, hence the same spacing:
     * - "plain": the web client ("My media", "Continue watching"...), an "h2.sectionTitle.padded-left" in the section;
     * - "container": Home Screen Sections, an "h2.sectionTitle" in a "div.sectionTitleContainer.padded-left".
     * Read from the other sections of the page; "plain" when none tells.
     */
    function getTitleStyle(container) {
        for (var i = 0; i < container.children.length; i++) {
            var child = container.children[i];
            if (!isRealSection(child)) {
                continue;
            }
            var titles = child.querySelectorAll('.sectionTitle');
            for (var j = 0; j < titles.length; j++) {
                var title = titles[j];
                if (title.closest('a, button')) {
                    continue;
                }
                if (title.parentNode === child) {
                    return 'plain';
                }
                if (title.parentNode.classList.contains('sectionTitleContainer')) {
                    return 'container';
                }
            }
        }
        return 'plain';
    }

    /**
     * Gives the title of the section the markup of the given style (see getTitleStyle). Changes the title only, in
     * place: the scroller is kept.
     */
    function applyTitleStyle(section, style) {
        if (section.getAttribute('data-title-style') === style) {
            return;
        }
        var title = section.querySelector('.sectionTitle') || section.querySelector('h2');
        var holder = title.parentNode === section ? null : title.parentNode;
        if (style === 'container') {
            title.className = 'sectionTitle sectionTitle-cards';
            if (!holder) {
                holder = document.createElement('div');
                holder.className = 'sectionTitleContainer sectionTitleContainer-cards padded-left';
                section.insertBefore(holder, title);
                holder.appendChild(title);
            }
        } else {
            title.className = 'sectionTitle sectionTitle-cards padded-left';
            if (holder) {
                section.insertBefore(title, holder);
                section.removeChild(holder);
            }
        }
        section.setAttribute('data-title-style', style);
    }

    function renderSection(api, data, titleStyle) {
        var section = document.createElement('div');
        section.className = 'verticalSection ' + SECTION_CLASS;
        section.setAttribute('data-genres-section', 'true');

        var title = document.createElement('h2');
        title.textContent = data.Title;
        section.appendChild(title);
        applyTitleStyle(section, titleStyle);

        var holder = document.createElement('div');
        holder.innerHTML = '<div is="emby-scroller" class="padded-top-focusscale padded-bottom-focusscale"'
            + ' data-centerfocus="true"><div is="emby-itemscontainer" class="itemsContainer scrollSlider focuscontainer-x"'
            + ' data-multiselect="false" data-contextmenu="false"></div></div>';
        var scroller = holder.firstChild;
        var slider = scroller.firstChild;
        for (var i = 0; i < data.Genres.length; i++) {
            slider.appendChild(createCard(api, data.Genres[i]));
        }
        section.appendChild(scroller);
        return section;
    }

    /**
     * Fingerprint of what the section shows, except the images: with the "random" background mode, the server returns
     * other images at each request, which must not rebuild (reload) the section.
     */
    function contentVersion(data) {
        var genres = (data.Genres || []).map(function (genre) {
            return [genre.Id, genre.Name];
        });
        return String(hashCode(JSON.stringify([data.Enabled, data.Title, data.Position, genres])));
    }

    /**
     * Returns the section data. While the home page is displayed the cached data is always used: the data is only
     * fetched again when the user comes back to the home page (allowRefresh) and the cache is old, so that the
     * section is never reloaded on its own after some time.
     */
    function fetchSection(api, allowRefresh) {
        var userId = api.getCurrentUserId();
        var now = Date.now();
        if (state.cache && state.cache.userId === userId && (!allowRefresh || now - state.cache.time < CACHE_DURATION)) {
            return Promise.resolve(state.cache.data);
        }
        if (state.loading && state.loading.userId === userId) {
            return state.loading.promise;
        }
        var promise = api.getJSON(api.getUrl('GenresSection/Section')).then(function (data) {
            if (data) {
                // The section is rebuilt only when what it shows changes.
                data.__version = contentVersion(data);
            }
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
    function ensureSection(allowRefresh) {
        var api = getApiClient();
        var container = findHomeContainer(document);
        if (!api || !container || !hasRenderedSections(container)) {
            return Promise.resolve(false);
        }

        return fetchSection(api, allowRefresh === true).then(function (data) {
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
            if (section && (section.getAttribute('data-user-id') !== userId
                || section.getAttribute('data-version') !== String(data.__version)
                || section.getAttribute('data-layout-tv') !== String(isTvLayout())
                || !isPlaced(current, section, computePlacement(current, section, data.Position)))) {
                // Replaced rather than moved: see placeSection.
                section.parentNode.removeChild(section);
                section = null;
            }
            if (!section) {
                // Only one section in the document.
                removeSections(document);
                section = renderSection(api, data, getTitleStyle(current));
                section.setAttribute('data-user-id', userId);
                section.setAttribute('data-version', String(data.__version));
                section.setAttribute('data-layout-tv', String(isTvLayout()));
            }
            // The other sections may be rendered or re-rendered after this one (Home Screen Sections).
            applyTitleStyle(section, getTitleStyle(current));
            placeSection(current, section, data.Position);
            ensureItemsContainerApi(section);
            return true;
        });
    }

    /**
     * When leaving or coming back to the home page, the web client calls pause() and resume() on every
     * ".itemsContainer" of the home sections. These methods come from the "emby-itemscontainer" custom element; if it
     * was not upgraded, no-op methods keep the home page working.
     */
    function ensureItemsContainerApi(section) {
        var containers = section.querySelectorAll('.itemsContainer');
        for (var i = 0; i < containers.length; i++) {
            var container = containers[i];
            if (typeof container.pause !== 'function') {
                container.pause = function () {};
            }
            if (typeof container.resume !== 'function') {
                container.resume = function () {
                    return Promise.resolve(false);
                };
            }
        }
    }

    /**
     * Schedules ensureSection. refresh: the user navigated (to the home page), the data may be fetched again if old;
     * DOM changes of the page only re-insert / re-place the section with the cached data.
     */
    function scheduleEnsure(refresh) {
        if (refresh === true) {
            state.refreshRequested = true;
        }
        if (state.scheduled) {
            return;
        }
        state.scheduled = true;
        window.setTimeout(function () {
            state.scheduled = false;
            var allowRefresh = state.refreshRequested;
            state.refreshRequested = false;
            ensureSection(allowRefresh).catch(function (error) {
                console.warn('[GenresSection] ', error);
            });
        }, 100);
    }

    function isOwnMutation(mutation) {
        var target = mutation.target;
        // The genre page (genre-view.js) is not a home page either.
        return target && target.closest && target.closest('.' + SECTION_CLASS + ', .genresSectionView') !== null;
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
                        scheduleEnsure(false);
                        return;
                    }
                }
            });
            state.observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
        }
        var onNavigation = function () {
            scheduleEnsure(true);
        };
        document.addEventListener('viewshow', onNavigation);
        window.addEventListener('hashchange', onNavigation);
        window.addEventListener('popstate', onNavigation);
        scheduleEnsure(true);
    }

    window.GenresSectionPlugin = {
        findHomeContainer: findHomeContainer,
        placeSection: placeSection,
        renderSection: renderSection,
        getTitleStyle: getTitleStyle,
        ensureSection: ensureSection,
        formatCounts: formatCounts,
        getGenrePageUrl: getGenrePageUrl,
        isTvLayout: isTvLayout,
        clearCache: function () {
            state.cache = null;
            state.loading = null;
        },
        /** Makes the cached data old, as after a while (tests). */
        expireCache: function () {
            if (state.cache) {
                state.cache.time = 0;
            }
        },
        stop: function () {
            if (state.observer) {
                state.observer.disconnect();
            }
        }
    };

    start();
})(window, document);
