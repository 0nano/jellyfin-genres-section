'use strict';

/*
 * Small Jellyfin API helper used by the end-to-end tests: startup wizard, libraries, scan, authentication.
 */

const BASE = process.env.JF_URL || 'http://localhost:8096';
const USER = 'admin';
const PASSWORD = 'admin-e2e';
const CLIENT = 'MediaBrowser Client="e2e", Device="e2e", DeviceId="genres-section-e2e", Version="1.0.0"';

function authHeader(token) {
    return token ? CLIENT + ', Token="' + token + '"' : CLIENT;
}

async function request(method, path, options) {
    options = options || {};
    const headers = { Authorization: authHeader(options.token) };
    let body;
    if (options.json !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(options.json);
    }
    const response = await fetch(BASE + path, { method, headers, body });
    if (options.raw) {
        return response;
    }
    if (!response.ok) {
        throw new Error(method + ' ' + path + ' => ' + response.status + ' ' + (await response.text()));
    }
    const text = await response.text();
    return text ? JSON.parse(text) : null;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(timeoutMs) {
    const end = Date.now() + (timeoutMs || 120000);
    while (Date.now() < end) {
        try {
            const response = await fetch(BASE + '/System/Info/Public');
            if (response.ok) {
                const info = await response.json();
                // While starting (migrations...) a temporary setup server answers with camelCase JSON:
                // the real server answers in PascalCase.
                if (info.Version) {
                    return info;
                }
            }
        } catch (e) {
            // not ready
        }
        await sleep(1000);
    }
    throw new Error('Jellyfin did not start');
}

async function completeWizard() {
    const info = await request('GET', '/System/Info/Public');
    if (info.StartupWizardCompleted) {
        return;
    }
    await request('POST', '/Startup/Configuration', { json: { UICulture: 'fr-FR', MetadataCountryCode: 'FR', PreferredMetadataLanguage: 'fr' } });
    await request('GET', '/Startup/User');
    await request('POST', '/Startup/User', { json: { Name: USER, Password: PASSWORD } });
    await request('POST', '/Startup/RemoteAccess', { json: { EnableRemoteAccess: true, EnableAutomaticPortMapping: false } });
    await request('POST', '/Startup/Complete');
}

async function login() {
    const result = await request('POST', '/Users/AuthenticateByName', { json: { Username: USER, Pw: PASSWORD } });
    return { token: result.AccessToken, userId: result.User.Id, serverId: result.ServerId, user: result.User };
}

function libraryOptions(type) {
    // Local metadata only (NFO + local images): the tests must not depend on the Internet.
    return {
        EnableRealtimeMonitor: false,
        EnableChapterImageExtraction: false,
        ExtractChapterImagesDuringLibraryScan: false,
        EnableTrickplayImageExtraction: false,
        SaveLocalMetadata: false,
        EnableInternetProviders: false,
        MetadataSavers: [],
        TypeOptions: (type === 'movies' ? ['Movie'] : ['Series', 'Season', 'Episode']).map((t) => ({
            Type: t,
            MetadataFetchers: [],
            MetadataFetcherOrder: [],
            ImageFetchers: [],
            ImageFetcherOrder: []
        }))
    };
}

async function addLibraries(token) {
    const existing = await request('GET', '/Library/VirtualFolders', { token });
    const libraries = [
        { name: 'Films', type: 'movies', path: '/media/movies' },
        { name: 'Séries', type: 'tvshows', path: '/media/shows' }
    ];
    for (const library of libraries) {
        if (existing.some((f) => f.Name === library.name)) {
            continue;
        }
        const query = new URLSearchParams({ name: library.name, collectionType: library.type, refreshLibrary: 'false', paths: library.path });
        await request('POST', '/Library/VirtualFolders?' + query, { token, json: { LibraryOptions: libraryOptions(library.type) } });
    }
}

async function countItems(token, userId, type) {
    const query = new URLSearchParams({ userId, includeItemTypes: type, recursive: 'true', Limit: '0' });
    const result = await request('GET', '/Items?' + query, { token });
    return result.TotalRecordCount;
}

async function scan(token, userId, expected) {
    await request('POST', '/Library/Refresh', { token });
    const end = Date.now() + 180000;
    while (Date.now() < end) {
        await sleep(2000);
        const tasks = await request('GET', '/ScheduledTasks?isHidden=false', { token });
        const scanTask = tasks.find((t) => t.Key === 'RefreshLibrary');
        const movies = await countItems(token, userId, 'Movie');
        const series = await countItems(token, userId, 'Series');
        if (scanTask && scanTask.State === 'Idle' && movies >= expected.movies && series >= expected.series) {
            return { movies, series };
        }
    }
    throw new Error('Library scan did not finish');
}

async function getPluginConfiguration(token, pluginId) {
    return request('GET', '/Plugins/' + pluginId + '/Configuration', { token });
}

async function setPluginConfiguration(token, pluginId, configuration) {
    return request('POST', '/Plugins/' + pluginId + '/Configuration', { token, json: configuration });
}

async function listPlugins(token) {
    return request('GET', '/Plugins', { token });
}

module.exports = {
    BASE,
    USER,
    PASSWORD,
    request,
    sleep,
    waitForServer,
    completeWizard,
    login,
    addLibraries,
    scan,
    countItems,
    getPluginConfiguration,
    setPluginConfiguration,
    listPlugins
};

const HSS_ID = 'b8298e01-2697-407a-b44d-aa8dc795e850';

async function enableHomeScreenSections() {
    const session = await login();
    const plugins = await listPlugins(session.token);
    const hss = plugins.find((p) => p.Name === 'Home Screen Sections' || p.Id.replace(/-/g, '') === HSS_ID.replace(/-/g, ''));
    if (!hss) {
        throw new Error('Home Screen Sections is not loaded: ' + plugins.map((p) => p.Name).join(', '));
    }
    const configuration = await getPluginConfiguration(session.token, hss.Id);
    configuration.Enabled = true;
    // Home Screen Sections shows nothing until sections are enabled in its configuration.
    const wanted = ['MyMedia', 'RecentlyAddedMovies', 'RecentlyAddedShows'];
    const existing = configuration.SectionSettings || [];
    configuration.SectionSettings = wanted.map((sectionId, index) => Object.assign(
        { LowerLimit: 0, UpperLimit: 1, ViewMode: 'Landscape', HideWatchedItems: false, PluginConfigurations: [] },
        existing.find((s) => s.SectionId === sectionId) || {},
        { SectionId: sectionId, Enabled: true, AllowUserOverride: true, OrderIndex: index }));
    await setPluginConfiguration(session.token, hss.Id, configuration);
    console.log('Home Screen Sections enabled');
}

module.exports.enableHomeScreenSections = enableHomeScreenSections;

// "node jellyfin.js setup|enable-hss|wait": prepares a freshly started server.
if (require.main === module) {
    (async () => {
        const command = process.argv[2];
        if (command === 'setup') {
            await waitForServer();
            await completeWizard();
            const session = await login();
            await addLibraries(session.token);
            const counts = await scan(session.token, session.userId, { movies: 7, series: 4 });
            console.log('Server ready:', JSON.stringify(counts));
        } else if (command === 'enable-hss') {
            await enableHomeScreenSections();
        } else if (command === 'wait') {
            await sleep(3000);
            await waitForServer();
            // The startup tasks (File Transformation registrations...) run right after the start.
            await sleep(5000);
            console.log('Server restarted');
        }
    })().catch((error) => {
        console.error(error);
        process.exit(1);
    });
}
