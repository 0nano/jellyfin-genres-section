/*
 * Genres Section - genre page.
 *
 * The page of a genre is a page of the web client, at #/genressection?genre={genreId}: it has the header, the menu,
 * the back button, the theme and the transitions of the other pages. The web client does not know this route and
 * renders its "page not found" page (#fallbackPage, with the classes of the library pages); this script replaces its
 * content with the genre, built with the markup and the classes of the web client: "verticalSection" sections with
 * "sectionTitle" titles, like the home page, and "itemsContainer vertical-wrap" grids of "card portraitCard" cards,
 * like the Movies and Shows libraries. The movies and the series are listed in two separate sections.
 */
(function (window, document) {
    'use strict';

    if (window.GenresSectionGenreView) {
        return;
    }

    var ROUTE = /^#!?\/genressection\/?(?:\?(.*))?$/i;
    var ROUTE_CLASS = 'genresSectionRoute';
    var PAGE_CLASS = 'genresSectionPage';
    var VIEW_CLASS = 'genresSectionView';
    var SORT_STORAGE_KEY = 'genresSection.sort';
    var SORTS = ['name', 'year', 'rating', 'added'];

    var TEXTS = {
        fr: {
            movies: 'Films',
            series: 'Séries',
            noMovies: 'Aucun film de ce genre.',
            noSeries: 'Aucune série de ce genre.',
            nothingHere: 'Rien ici.',
            notFound: 'Ce genre n\'existe pas ou n\'est plus configuré.',
            error: 'Impossible de charger le contenu de ce genre.',
            sortBy: 'Trier par',
            name: 'Nom',
            year: 'Année',
            rating: 'Note',
            added: 'Date d\'ajout'
        },
        en: {
            movies: 'Movies',
            series: 'Shows',
            noMovies: 'No movie in this genre.',
            noSeries: 'No show in this genre.',
            nothingHere: 'Nothing here.',
            notFound: 'This genre does not exist or is no longer configured.',
            error: 'Unable to load the content of this genre.',
            sortBy: 'Sort by',
            name: 'Name',
            year: 'Year',
            rating: 'Rating',
            added: 'Date added'
        }
    };

    var state = {
        observer: null,
        request: 0
    };

    function getTexts() {
        var lang = (document.documentElement.getAttribute('lang') || window.navigator.language || 'en').toLowerCase();
        return lang.indexOf('fr') === 0 ? TEXTS.fr : TEXTS.en;
    }

    /**
     * The id of the genre when the current route is the genre page, otherwise null ('' without id).
     */
    function getGenreId(hash) {
        var match = ROUTE.exec(hash || '');
        if (!match) {
            return null;
        }
        // Not "id": the web client reads that parameter of any page as the id of an item (/Items/{id}/Ancestors).
        return new URLSearchParams(match[1] || '').get('genre') || '';
    }

    function getPageUrl(genreId) {
        return '#/genressection?genre=' + encodeURIComponent(genreId);
    }

    function getApiClient() {
        var api = window.ApiClient;
        if (!api || typeof api.getUrl !== 'function' || typeof api.getJSON !== 'function') {
            return null;
        }
        return api;
    }

    function getServerId(api) {
        if (typeof api.serverId === 'function') {
            return api.serverId();
        }
        return api._serverInfo && api._serverInfo.Id;
    }

    function readSort() {
        try {
            var value = window.localStorage.getItem(SORT_STORAGE_KEY);
            return SORTS.indexOf(value) >= 0 ? value : 'name';
        } catch (e) {
            return 'name';
        }
    }

    function writeSort(value) {
        try {
            window.localStorage.setItem(SORT_STORAGE_KEY, value);
        } catch (e) {
            // Storage unavailable: the sort is not remembered.
        }
    }

    function compareText(a, b) {
        return String(a || '').localeCompare(String(b || ''), undefined, { sensitivity: 'base', numeric: true });
    }

    /**
     * Sorts a copy of the items.
     */
    function sortItems(items, mode) {
        var copy = (items || []).slice();
        var byName = function (a, b) {
            return compareText(a.SortName || a.Name, b.SortName || b.Name);
        };
        var comparers = {
            name: byName,
            year: function (a, b) {
                return ((b.ProductionYear || 0) - (a.ProductionYear || 0)) || byName(a, b);
            },
            rating: function (a, b) {
                return ((b.CommunityRating || 0) - (a.CommunityRating || 0)) || byName(a, b);
            },
            added: function (a, b) {
                return compareText(b.DateCreated, a.DateCreated) || byName(a, b);
            }
        };
        copy.sort(comparers[mode] || byName);
        return copy;
    }

    /**
     * The poster of the item; the thumb or the backdrop (cropped to the card, as the web client does) without poster.
     */
    function getImageUrl(api, item) {
        var tags = item.ImageTags || {};
        var type = null;
        var tag = null;
        if (tags.Primary) {
            type = 'Primary';
            tag = tags.Primary;
        } else if (tags.Thumb) {
            type = 'Thumb';
            tag = tags.Thumb;
        } else if (item.BackdropImageTags && item.BackdropImageTags.length) {
            type = 'Backdrop';
            tag = item.BackdropImageTags[0];
        }
        if (!type) {
            return null;
        }
        return api.getUrl('Items/' + item.Id + '/Images/' + type, { fillHeight: 446, fillWidth: 297, quality: 96, tag: tag });
    }

    function getDetailsUrl(item, serverId) {
        var url = '#/details?id=' + encodeURIComponent(item.Id);
        var server = item.ServerId || serverId;
        if (server) {
            url += '&serverId=' + encodeURIComponent(server);
        }
        return url;
    }

    function getYears(item) {
        if (!item.ProductionYear) {
            return '';
        }
        var years = String(item.ProductionYear);
        if (item.Type === 'Series') {
            if (item.Status === 'Continuing') {
                years += ' - …';
            } else if (item.EndDate) {
                var endYear = new Date(item.EndDate).getFullYear();
                if (endYear && endYear !== item.ProductionYear) {
                    years += ' - ' + endYear;
                }
            }
        }
        return years;
    }

    function element(tag, className, text) {
        var node = document.createElement(tag);
        if (className) {
            node.className = className;
        }
        if (text !== undefined) {
            node.textContent = text;
        }
        return node;
    }

    /**
     * A card with the markup and the classes of the cards of the libraries (cardBuilder, "portraitCard" shape, title
     * and year under the image, played indicator).
     */
    function createCard(api, item, serverId) {
        var url = getDetailsUrl(item, serverId);
        var card = element('div', 'card portraitCard card-hoverable card-withuserdata ' + VIEW_CLASS + '-card');
        card.setAttribute('data-id', item.Id);
        card.setAttribute('data-type', item.Type || '');

        var box = element('div', 'cardBox cardBox-bottompadded');
        card.appendChild(box);
        var scalable = element('div', 'cardScalable');
        box.appendChild(scalable);
        scalable.appendChild(element('div', 'cardPadder cardPadder-portrait'));

        var image = element('a', 'cardImageContainer coveredImage cardContent');
        image.href = url;
        image.setAttribute('aria-label', item.Name || '');
        var imageUrl = getImageUrl(api, item);
        if (imageUrl) {
            image.style.backgroundImage = 'url("' + imageUrl.replace(/"/g, '%22') + '")';
        } else {
            image.classList.add('defaultCardBackground', 'defaultCardBackground' + ((String(item.Id).length % 5) + 1));
            image.appendChild(element('span', 'cardImageIcon material-icons ' + (item.Type === 'Series' ? 'tv' : 'movie')));
        }

        var userData = item.UserData || {};
        var indicator = null;
        if (userData.Played) {
            indicator = element('div', 'playedIndicator indicator');
            indicator.appendChild(element('span', 'material-icons indicatorIcon check'));
        } else if (item.Type === 'Series' && userData.UnplayedItemCount) {
            indicator = element('div', 'countIndicator indicator', String(userData.UnplayedItemCount));
        }
        if (indicator) {
            var indicators = element('div', 'cardIndicators');
            indicators.appendChild(indicator);
            image.appendChild(indicators);
        }
        scalable.appendChild(image);

        var title = element('div', 'cardText cardTextCentered cardText-first');
        var titleBdi = element('bdi');
        var titleLink = element('a', 'textActionButton', item.Name || '');
        titleLink.href = url;
        titleLink.title = item.Name || '';
        titleBdi.appendChild(titleLink);
        title.appendChild(titleBdi);
        box.appendChild(title);

        var secondary = element('div', 'cardText cardTextCentered cardText-secondary');
        var secondaryBdi = element('bdi', null, getYears(item) || ' ');
        secondary.appendChild(secondaryBdi);
        box.appendChild(secondary);
        return card;
    }

    function createSection(kind) {
        var section = element('div', 'verticalSection ' + VIEW_CLASS + '-section ' + VIEW_CLASS + '-' + kind + ' hide');
        section.innerHTML = '<div class="sectionTitleContainer sectionTitleContainer-cards padded-left padded-right">'
            + '<h2 class="sectionTitle sectionTitle-cards"></h2></div>'
            + '<div is="emby-itemscontainer" class="itemsContainer vertical-wrap padded-left padded-right focuscontainer-x"'
            + ' data-multiselect="false" data-contextmenu="false"></div>';
        return section;
    }

    /**
     * The skeleton of the page: title, sort, message, then a section for the movies and one for the series.
     */
    function createView(genreId, texts) {
        var view = element('div', VIEW_CLASS + ' padded-bottom-page');
        view.setAttribute('data-genre-id', genreId);

        var header = element('div', VIEW_CLASS + '-header padded-left padded-right');
        header.appendChild(element('h1', VIEW_CLASS + '-title'));
        var toolbar = element('div', VIEW_CLASS + '-toolbar hide');
        var options = SORTS.map(function (sort) {
            return '<option value="' + sort + '">' + texts[sort].replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</option>';
        }).join('');
        // Created as markup so that the web client upgrades it to its "emby-select" (label, arrow, theme colors).
        toolbar.innerHTML = '<div class="selectContainer ' + VIEW_CLASS + '-sort">'
            + '<select is="emby-select" id="' + VIEW_CLASS + '-sort" class="emby-select-withcolor ' + VIEW_CLASS + '-sortSelect" label="' + texts.sortBy + '">' + options + '</select></div>';
        header.appendChild(toolbar);
        view.appendChild(header);

        var message = element('div', 'noItemsMessage centerMessage padded-left padded-right ' + VIEW_CLASS + '-message hide');
        message.appendChild(element('h1', null, texts.nothingHere));
        message.appendChild(element('p'));
        view.appendChild(message);

        view.appendChild(createSection('movies'));
        view.appendChild(createSection('series'));
        return view;
    }

    function showMessage(view, text) {
        var message = view.querySelector('.' + VIEW_CLASS + '-message');
        message.querySelector('p').textContent = text;
        message.classList.remove('hide');
    }

    function fillSection(api, section, title, emptyText, items, serverId) {
        section.classList.remove('hide');
        section.querySelector('.sectionTitle').textContent = title;
        var container = section.querySelector('.itemsContainer');
        container.innerHTML = '';
        if (!items.length) {
            container.appendChild(element('p', VIEW_CLASS + '-empty', emptyText));
            return;
        }
        var fragment = document.createDocumentFragment();
        items.forEach(function (item) {
            fragment.appendChild(createCard(api, item, serverId));
        });
        container.appendChild(fragment);
    }

    /**
     * Shows the name of the genre as the title of the page: in the header of the web client when it shows one (the
     * "legacy" layouts), otherwise at the top of the page.
     */
    function setTitle(page, view, name) {
        page.setAttribute('data-title', name);
        document.title = name;
        var title = view.querySelector('.' + VIEW_CLASS + '-title');
        title.textContent = name;
        var headerTitle = document.querySelector('.skinHeader .pageTitle');
        if (headerTitle && headerTitle.offsetParent !== null && headerTitle.getClientRects().length) {
            headerTitle.classList.remove('pageTitleWithLogo', 'pageTitleWithDefaultLogo');
            headerTitle.style.backgroundImage = '';
            headerTitle.textContent = name;
            title.classList.add('hide');
        }
    }

    function render(api, view, data, sort) {
        var texts = getTexts();
        var serverId = getServerId(api);
        var movies = view.querySelector('.' + VIEW_CLASS + '-movies');
        var series = view.querySelector('.' + VIEW_CLASS + '-series');
        if (data.IncludeMovies !== false) {
            fillSection(api, movies, texts.movies, texts.noMovies, sortItems(data.Movies, sort), serverId);
        } else {
            movies.classList.add('hide');
        }
        if (data.IncludeSeries !== false) {
            fillSection(api, series, texts.series, texts.noSeries, sortItems(data.Series, sort), serverId);
        } else {
            series.classList.add('hide');
        }
    }

    function load(api, page, view, genreId) {
        var texts = getTexts();
        var request = ++state.request;
        if (!genreId) {
            showMessage(view, texts.notFound);
            return Promise.resolve();
        }
        var url = api.getUrl('GenresSection/Genres/' + encodeURIComponent(genreId) + '/Items');
        return Promise.resolve(api.getJSON(url)).then(function (data) {
            if (request !== state.request || !view.isConnected) {
                return;
            }
            setTitle(page, view, data.Name);
            var select = view.querySelector('.' + VIEW_CLASS + '-sortSelect');
            select.value = readSort();
            view.querySelector('.' + VIEW_CLASS + '-toolbar').classList.remove('hide');
            render(api, view, data, select.value);
            select.addEventListener('change', function () {
                writeSort(select.value);
                render(api, view, data, select.value);
            });
        }, function (error) {
            if (request !== state.request || !view.isConnected) {
                return;
            }
            var status = error && (error.status || (error.response && error.response.status));
            if (status !== 404) {
                console.error('[GenresSection]', error);
            }
            showMessage(view, status === 404 ? texts.notFound : texts.error);
        });
    }

    /**
     * The "page not found" page that the web client shows for the route of the genre page.
     */
    function findPage() {
        var pages = document.querySelectorAll('#fallbackPage');
        for (var i = pages.length - 1; i >= 0; i--) {
            if (!pages[i].classList.contains('hide')) {
                return pages[i];
            }
        }
        return null;
    }

    /**
     * Shows the genre of the current route in the page of the web client. Synchronous, so that the "page not found"
     * text is never painted; does nothing when the page already shows that genre.
     */
    /**
     * Opens a route of the web client like its own cards do: through its router (appRouter, window.Emby.Page) rather
     * than by following the link, so that the history and the back button of the apps (iOS, Android...) work as on
     * the other pages. Without the router, the link is followed.
     */
    function openRoute(event, href) {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
            return;
        }
        var router = window.Emby && window.Emby.Page;
        if (!router || typeof router.show !== 'function') {
            return;
        }
        event.preventDefault();
        Promise.resolve(router.show(href)).catch(function (error) {
            console.error('[GenresSection]', error);
        });
    }

    /**
     * The page of the web client is kept when it shows another unknown route: removes the genre from it.
     */
    function clean(page) {
        page.classList.remove(PAGE_CLASS, 'noSecondaryNavPage');
        var view = page.querySelector('.' + VIEW_CLASS);
        if (view) {
            view.parentNode.removeChild(view);
        }
    }

    function scheduleClean() {
        // Later than the router, which removes the page itself when it shows a known route: until then, the page
        // keeps the genre rather than showing its "page not found" text.
        window.setTimeout(function () {
            if (getGenreId(window.location.hash) !== null) {
                return;
            }
            var pages = document.querySelectorAll('#fallbackPage.' + PAGE_CLASS);
            for (var i = 0; i < pages.length; i++) {
                clean(pages[i]);
            }
        }, 500);
    }

    /**
     * Shows the genre of the current route in the page of the web client. Synchronous, so that the "page not found"
     * text is never painted; does nothing when the page already shows that genre.
     */
    function ensure() {
        var genreId = getGenreId(window.location.hash);
        // Hides the content of the "page not found" page from the start of the navigation (genres-section.css).
        document.documentElement.classList.toggle(ROUTE_CLASS, genreId !== null);
        if (genreId === null) {
            if (document.querySelector('#fallbackPage.' + PAGE_CLASS)) {
                scheduleClean();
            }
            return null;
        }
        var page = findPage();
        var api = getApiClient();
        if (!page || !api) {
            return null;
        }
        // "noSecondaryNavPage": a page without tabs, like the native pages without tabs (search, settings...). Without
        // it, the web client and themes such as ElegantFin leave room at the top for a row of tabs.
        page.classList.add(PAGE_CLASS, 'noSecondaryNavPage');
        var view = page.querySelector('.' + VIEW_CLASS);
        if (view && view.getAttribute('data-genre-id') === genreId) {
            return null;
        }
        if (view) {
            view.parentNode.removeChild(view);
        }
        view = createView(genreId, getTexts());
        view.addEventListener('click', function (event) {
            var link = event.target && event.target.closest ? event.target.closest('a[href^="#/"]') : null;
            if (link && view.contains(link)) {
                openRoute(event, link.getAttribute('href'));
            }
        });
        page.appendChild(view);
        return load(api, page, view, genreId);
    }

    function isOwnMutation(mutation) {
        var target = mutation.target;
        return target && target.closest && target.closest('.' + VIEW_CLASS) !== null;
    }

    function start() {
        if (!document.body) {
            document.addEventListener('DOMContentLoaded', start);
            return;
        }
        var MutationObserverImpl = window.MutationObserver || window.WebKitMutationObserver;
        if (MutationObserverImpl) {
            state.observer = new MutationObserverImpl(function (mutations) {
                if (getGenreId(window.location.hash) === null) {
                    return;
                }
                for (var i = 0; i < mutations.length; i++) {
                    if (!isOwnMutation(mutations[i])) {
                        ensure();
                        return;
                    }
                }
            });
            state.observer.observe(document.body, { childList: true, subtree: true });
        }
        document.addEventListener('viewshow', ensure);
        window.addEventListener('hashchange', ensure);
        window.addEventListener('popstate', ensure);
        ensure();
    }

    window.GenresSectionGenreView = {
        getGenreId: getGenreId,
        getPageUrl: getPageUrl,
        sortItems: sortItems,
        getImageUrl: getImageUrl,
        getDetailsUrl: getDetailsUrl,
        getYears: getYears,
        createCard: createCard,
        ensure: ensure,
        openRoute: openRoute,
        stop: function () {
            if (state.observer) {
                state.observer.disconnect();
            }
        }
    };

    start();
})(window, document);
