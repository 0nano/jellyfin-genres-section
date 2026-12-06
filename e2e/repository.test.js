'use strict';

/*
 * Installation from a plugin repository, as a user would do it: the manifest produced by scripts/manifest.js and the
 * zips produced by scripts/package.sh are served by a local web server (run.sh repository). Jellyfin reads the
 * manifest, checks the MD5 checksum of the zip, installs the plugin and then updates it to the newest version.
 *
 * REPO_URL: URL of the repository as seen from the Jellyfin container.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const jf = require('./jellyfin');

const PLUGIN_ID = 'ddd64aee-7d8e-4b63-b69f-6d0bf9fd0a2c';
const REPO_URL = process.env.REPO_URL;
const MANIFEST_URL = REPO_URL + '/manifest.json';
const OLD_VERSION = process.env.REPO_OLD_VERSION || '1.0.0.0';
const NEW_VERSION = process.env.REPO_NEW_VERSION || '1.1.0.0';

let session;

function sameId(a, b) {
    return String(a).replace(/-/g, '').toLowerCase() === String(b).replace(/-/g, '').toLowerCase();
}

async function restart() {
    await jf.request('POST', '/System/Restart', { token: session.token });
    // Wait for the server to stop answering, then for it to come back.
    const end = Date.now() + 30000;
    while (Date.now() < end) {
        try {
            const response = await fetch(jf.BASE + '/System/Info/Public');
            if (!response.ok) {
                break;
            }
        } catch (e) {
            break;
        }
        await jf.sleep(500);
    }
    await jf.waitForServer();
    await jf.sleep(3000);
    session = await jf.login();
}

async function findPlugin() {
    const plugins = await jf.listPlugins(session.token);
    return plugins.filter((p) => sameId(p.Id, PLUGIN_ID));
}

async function install(version) {
    const query = new URLSearchParams({ assemblyGuid: PLUGIN_ID, version: version, repositoryUrl: MANIFEST_URL });
    await jf.request('POST', '/Packages/Installed/' + encodeURIComponent('Genres Section') + '?' + query, { token: session.token });
    // The installation runs in the background: wait for the package to leave the installation queue.
    const end = Date.now() + 60000;
    while (Date.now() < end) {
        const pending = await jf.request('GET', '/Packages/Installing', { token: session.token }).catch(() => []);
        if (!pending || !pending.some((p) => sameId(p.PackageId || p.Id || '', PLUGIN_ID))) {
            break;
        }
        await jf.sleep(500);
    }
}

test.before(async () => {
    assert.ok(REPO_URL, 'REPO_URL is required');
    await jf.waitForServer();
    await jf.completeWizard();
    session = await jf.login();
});

test('the plugin is not installed before the test', async () => {
    assert.deepEqual(await findPlugin(), []);
});

test('the repository manifest is read by Jellyfin with every version', async () => {
    await jf.request('POST', '/Repositories', {
        token: session.token,
        json: [{ Name: 'Genres Section (e2e)', Url: MANIFEST_URL, Enabled: true }]
    });
    const packages = await jf.request('GET', '/Packages', { token: session.token });
    const plugin = packages.find((p) => sameId(p.guid, PLUGIN_ID));
    assert.ok(plugin, 'package listed: ' + packages.map((p) => p.name).join(', '));
    assert.equal(plugin.name, 'Genres Section');
    assert.equal(plugin.owner, '0nano');
    assert.deepEqual(plugin.versions.map((v) => v.version), [NEW_VERSION, OLD_VERSION]);
});

test('an older version is installed from the repository (checksum verified)', async () => {
    await install(OLD_VERSION);
    // Jellyfin only installs the zip when its MD5 checksum matches the one of the manifest.
    const plugins = await findPlugin();
    assert.deepEqual(plugins.map((p) => p.Version), [OLD_VERSION], JSON.stringify(plugins));
});

test('after a restart the plugin runs, updated to the newest version of the repository', async () => {
    // At startup Jellyfin loads the installed version, then its plugin update task installs the newest version of
    // the repository (the manifest lists it first). A second restart activates it.
    await restart();
    await install(NEW_VERSION);
    await restart();
    const plugins = await findPlugin();
    const active = plugins.filter((p) => p.Status === 'Active');
    assert.deepEqual(active.map((p) => p.Version), [NEW_VERSION], JSON.stringify(plugins));
    for (const plugin of plugins.filter((p) => p.Version !== NEW_VERSION)) {
        assert.notEqual(plugin.Status, 'Active', 'older versions are superseded');
    }
});

test('the installed plugin works: configuration, API and script injection', async () => {
    const configuration = await jf.getPluginConfiguration(session.token, PLUGIN_ID);
    assert.ok(configuration.Genres.length >= 10);
    const defaults = await jf.request('GET', '/GenresSection/DefaultGenres', { token: session.token });
    assert.ok(defaults.length >= 10);
    const section = await jf.request('GET', '/GenresSection/Section', { token: session.token });
    assert.equal(section.Enabled, true);
    const html = await (await fetch(jf.BASE + '/web/', { headers: { 'Accept-Encoding': 'identity' } })).text();
    assert.equal(html.split('GenresSection/client.js').length - 1, 1);
});
