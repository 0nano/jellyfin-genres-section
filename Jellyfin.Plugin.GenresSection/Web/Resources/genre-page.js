/*
 * Genres Section - genre page.
 * Lists the movies and the series of a genre in two separate sections.
 * The page is served by the plugin at {baseUrl}/GenresSection/Genre?id={genreId}; the data is loaded with the
 * access token of the user (stored by the home page script before opening the page, or read from the
 * credentials of the web client).
 */
(function (window, document) {
    'use strict';

    var AUTH_STORAGE_KEY = 'genresSection.auth';
    var CREDENTIALS_KEY = 'jellyfin_credentials';

    var TEXTS = {
        fr: {
            movies: 'Films',
            series: 'Séries',
            noMovies: 'Aucun film de ce genre.',
            noSeries: 'Aucune série de ce genre.',
            loading: 'Chargement…',
            notFound: 'Ce genre n\'existe pas ou n\'est plus configuré.',
            error: 'Impossible de charger le contenu de ce genre.',
            sortBy: 'Trier par',
            sortName: 'Nom',
            sortYear: 'Année',
            sortRating: 'Note',
            sortAdded: 'Date d\'ajout',
            back: 'Retour',
            home: 'Accueil'
        },
        en: {
            movies: 'Movies',
            series: 'Series',
            noMovies: 'No movie in this genre.',
            noSeries: 'No series in this genre.',
            loading: 'Loading…',
            notFound: 'This genre does not exist or is no longer configured.',
            error: 'Unable to load the content of this genre.',
            sortBy: 'Sort by',
            sortName: 'Name',
            sortYear: 'Year',
            sortRating: 'Rating',
            sortAdded: 'Date added',
            back: 'Back',
            home: 'Home'
        }
    };

    function getTexts(language) {
        var lang = (language || 'en').toLowerCase();
        return lang.indexOf('fr') === 0 ? TEXTS.fr : TEXTS.en;
    }

    /**
     * The base path of the server ("" or "/jellyfin" when a base URL is configured).
     */
    function getBasePath(pathname) {
        var match = /^(.*?)\/GenresSection\/Genre\/?$/i.exec(pathname || '');
        return match ? match[1] : '';
    }

    function safeParse(value) {
        if (!value) {
            return null;
        }
        try {
            return JSON.parse(value);
        } catch (e) {
            return null;
        }
    }

    function readStorage(storage, key) {
        try {
            return storage ? storage.getItem(key) : null;
        } catch (e) {
            return null;
        }
    }

    /**
     * Finds the credentials of the user: first the ones stored by the home page script, then the ones of the web client.
     */
    function getAuth(sessionStorage, localStorage) {
        var stored = safeParse(readStorage(sessionStorage, AUTH_STORAGE_KEY));
        if (stored && stored.token && stored.userId) {
            return stored;
        }

        var credentials = safeParse(readStorage(localStorage, CREDENTIALS_KEY));
        var servers = credentials && credentials.Servers;
        if (servers && servers.length) {
            var candidates = servers.filter(function (server) {
                return server && server.AccessToken && server.UserId;
            });
            candidates.sort(function (a, b) {
                return (b.DateLastAccessed || 0) - (a.DateLastAccessed || 0);
            });
            if (candidates.length) {
                return { token: candidates[0].AccessToken, userId: candidates[0].UserId, serverId: candidates[0].Id };
            }
        }
        return null;
    }

    function getQueryParameter(search, name) {
        var params = new URLSearchParams(search || '');
        return params.get(name);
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

    function getImage(basePath, item) {
        var tags = item.ImageTags || {};
        if (tags.Primary) {
            return basePath + '/Items/' + encodeURIComponent(item.Id) + '/Images/Primary?fillHeight=480&quality=90&tag=' + encodeURIComponent(tags.Primary);
        }
        if (item.BackdropImageTags && item.BackdropImageTags.length) {
            return basePath + '/Items/' + encodeURIComponent(item.Id) + '/Images/Backdrop?fillHeight=480&quality=90&tag=' + encodeURIComponent(item.BackdropImageTags[0]);
        }
        if (tags.Thumb) {
            return basePath + '/Items/' + encodeURIComponent(item.Id) + '/Images/Thumb?fillHeight=480&quality=90&tag=' + encodeURIComponent(tags.Thumb);
        }
        return null;
    }

    function getDetailsUrl(basePath, item, serverId) {
        var url = basePath + '/web/#/details?id=' + encodeURIComponent(item.Id);
        var server = item.ServerId || serverId;
        if (server) {
            url += '&serverId=' + encodeURIComponent(server);
        }
        return url;
    }

    function getSubtitle(item) {
        var parts = [];
        if (item.ProductionYear) {
            var year = String(item.ProductionYear);
            if (item.Type === 'Series' && item.EndDate && item.Status === 'Ended') {
                var endYear = new Date(item.EndDate).getFullYear();
                if (endYear && endYear !== item.ProductionYear) {
                    year += ' - ' + endYear;
                }
            }
            parts.push(year);
        }
        if (item.CommunityRating) {
            parts.push('★ ' + Number(item.CommunityRating).toFixed(1));
        }
        return parts.join(' · ');
    }

    function createCard(doc, basePath, item, serverId) {
        var link = doc.createElement('a');
        link.className = 'gp-card';
        link.href = getDetailsUrl(basePath, item, serverId);
        link.title = item.Name || '';
        link.setAttribute('data-item-id', item.Id);
        link.setAttribute('data-item-type', item.Type || '');

        var image = doc.createElement('div');
        image.className = 'gp-card-image';
        var url = getImage(basePath, item);
        if (url) {
            image.style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")';
        } else {
            image.classList.add('gp-noimage');
            image.textContent = item.Name || '';
        }
        if (item.UserData && item.UserData.Played) {
            var played = doc.createElement('span');
            played.className = 'gp-played';
            played.textContent = '✓';
            image.appendChild(played);
        }
        link.appendChild(image);

        var title = doc.createElement('div');
        title.className = 'gp-card-title';
        title.textContent = item.Name || '';
        link.appendChild(title);

        var subtitle = doc.createElement('div');
        subtitle.className = 'gp-card-subtitle';
        subtitle.textContent = getSubtitle(item);
        link.appendChild(subtitle);
        return link;
    }

    function renderSection(doc, section, title, emptyText, items, basePath, serverId) {
        section.hidden = false;
        section.querySelector('.gp-section-name').textContent = title;
        section.querySelector('.gp-section-count').textContent = '(' + items.length + ')';
        var grid = section.querySelector('.gp-grid');
        grid.innerHTML = '';
        if (!items.length) {
            var empty = doc.createElement('p');
            empty.className = 'gp-empty';
            empty.textContent = emptyText;
            grid.appendChild(empty);
            return;
        }
        var fragment = doc.createDocumentFragment();
        items.forEach(function (item) {
            fragment.appendChild(createCard(doc, basePath, item, serverId));
        });
        grid.appendChild(fragment);
    }

    /**
     * Renders the genre: the movies and the series are rendered in two separate sections.
     */
    function render(doc, data, options) {
        var texts = options.texts;
        var sort = options.sort || 'name';
        doc.title = data.Name;
        doc.getElementById('gp-title').textContent = data.Name;
        doc.getElementById('gp-message').textContent = '';

        var moviesSection = doc.getElementById('gp-movies');
        var seriesSection = doc.getElementById('gp-series');
        var jump = doc.getElementById('gp-jump');
        jump.innerHTML = '';

        function addJump(target, label, count) {
            var link = doc.createElement('a');
            link.href = '#' + target;
            link.textContent = label + ' (' + count + ')';
            jump.appendChild(link);
        }

        if (data.IncludeMovies) {
            renderSection(doc, moviesSection, texts.movies, texts.noMovies, sortItems(data.Movies, sort), options.basePath, options.serverId);
            addJump('gp-movies', texts.movies, data.Movies.length);
        } else {
            moviesSection.hidden = true;
        }

        if (data.IncludeSeries) {
            renderSection(doc, seriesSection, texts.series, texts.noSeries, sortItems(data.Series, sort), options.basePath, options.serverId);
            addJump('gp-series', texts.series, data.Series.length);
        } else {
            seriesSection.hidden = true;
        }

        doc.getElementById('gp-toolbar').hidden = false;
    }

    function setupTexts(doc, texts) {
        doc.getElementById('gp-sort-label').textContent = texts.sortBy;
        var options = doc.getElementById('gp-sort').options;
        options[0].textContent = texts.sortName;
        options[1].textContent = texts.sortYear;
        options[2].textContent = texts.sortRating;
        options[3].textContent = texts.sortAdded;
        doc.getElementById('gp-back').setAttribute('aria-label', texts.back);
        doc.getElementById('gp-home').setAttribute('aria-label', texts.home);
    }

    function load() {
        var texts = getTexts(window.navigator.language);
        var basePath = getBasePath(window.location.pathname);
        var homeUrl = basePath + '/web/#/home';
        var genreId = getQueryParameter(window.location.search, 'id');
        var message = document.getElementById('gp-message');
        document.documentElement.lang = texts === TEXTS.fr ? 'fr' : 'en';
        setupTexts(document, texts);

        var auth = getAuth(window.sessionStorage, window.localStorage);
        var back = document.getElementById('gp-back');
        back.href = (auth && auth.returnUrl) || homeUrl;
        document.getElementById('gp-home').href = homeUrl;
        back.addEventListener('click', function (event) {
            if (window.history.length > 1 && document.referrer && document.referrer.indexOf(window.location.origin) === 0) {
                event.preventDefault();
                window.history.back();
            }
        });

        if (!auth) {
            exported.redirect(basePath + '/web/#/login');
            return Promise.resolve();
        }
        if (!genreId) {
            message.textContent = texts.notFound;
            return Promise.resolve();
        }

        message.textContent = texts.loading;
        var url = basePath + '/GenresSection/Genres/' + encodeURIComponent(genreId) + '/Items';
        return window.fetch(url, {
            headers: {
                Accept: 'application/json',
                Authorization: 'MediaBrowser Client="Genres Section", Device="Web", DeviceId="genres-section", Version="1.0.0", Token="' + auth.token + '"'
            },
            credentials: 'same-origin'
        }).then(function (response) {
            if (response.status === 401) {
                try {
                    window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
                } catch (e) {
                    // ignore
                }
                exported.redirect(basePath + '/web/#/login');
                return null;
            }
            if (response.status === 404) {
                message.textContent = texts.notFound;
                return null;
            }
            if (!response.ok) {
                throw new Error('HTTP ' + response.status);
            }
            return response.json();
        }).then(function (data) {
            if (!data) {
                return;
            }
            var sortSelect = document.getElementById('gp-sort');
            var options = { texts: texts, basePath: basePath, serverId: auth.serverId, sort: sortSelect.value };
            render(document, data, options);
            sortSelect.addEventListener('change', function () {
                options.sort = sortSelect.value;
                render(document, data, options);
            });
        }).catch(function (error) {
            console.error('[GenresSection]', error);
            message.textContent = texts.error;
        });
    }

    var exported = {
        redirect: function (url) {
            window.location.replace(url);
        },
        getBasePath: getBasePath,
        getAuth: getAuth,
        sortItems: sortItems,
        getImage: getImage,
        getDetailsUrl: getDetailsUrl,
        getTexts: getTexts,
        render: render,
        load: load
    };
    window.GenresSectionGenrePage = exported;

    if (!window.GenresSectionGenrePageNoAutoStart) {
        load();
    }
})(window, document);
