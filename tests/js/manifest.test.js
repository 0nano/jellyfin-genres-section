'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const manifest = require('../../scripts/manifest.js');

const ROOT = path.resolve(__dirname, '..', '..');
const CONFIG = manifest.readBuildConfig(path.join(ROOT, 'build.yaml'));
const CHECKSUM = '0123456789abcdef0123456789abcdef';

function release(version, extra) {
    return Object.assign({
        version: version,
        url: 'https://example.org/genres-section_' + version + '.zip',
        checksum: CHECKSUM,
        timestamp: '2026-12-06T10:00:00.000Z'
    }, extra || {});
}

test('build.yaml is read: scalars, folded blocks and lists', () => {
    assert.equal(CONFIG.name, 'Genres Section');
    assert.equal(CONFIG.guid, 'ddd64aee-7d8e-4b63-b69f-6d0bf9fd0a2c');
    assert.equal(CONFIG.targetAbi, '12.0.0.0');
    assert.equal(CONFIG.owner, '0nano');
    assert.deepEqual(CONFIG.artifacts, ['Jellyfin.Plugin.GenresSection.dll']);
    assert.match(CONFIG.description, /^Ajoute sur la page d'accueil .* Compatible avec ou sans/);
    assert.ok(!CONFIG.description.includes('\n'), 'a folded block is joined on one line');

    const parsed = manifest.parseBuildYaml('a: "x"\nb: y\nc: |\n  line 1\n  line 2\nd: >\n  p1 a\n  p1 b\n\n  p2\nlist:\n- "one"\n- two\n');
    assert.deepEqual(parsed, { a: 'x', b: 'y', c: 'line 1\nline 2', d: 'p1 a p1 b\np2', list: ['one', 'two'] });
});

test('the guid of build.yaml is the plugin id', () => {
    const plugin = fs.readFileSync(path.join(ROOT, 'Jellyfin.Plugin.GenresSection', 'Plugin.cs'), 'utf8');
    assert.ok(plugin.toLowerCase().includes(CONFIG.guid), 'Plugin.cs and build.yaml must share the same guid');
});

test('tags and versions are normalised to 4 parts', () => {
    assert.equal(manifest.normalizeVersion('v1.2.3'), '1.2.3.0');
    assert.equal(manifest.normalizeVersion('1.2'), '1.2.0.0');
    assert.equal(manifest.normalizeVersion('v2'), '2.0.0.0');
    assert.equal(manifest.normalizeVersion('1.2.3.4'), '1.2.3.4');
    assert.equal(manifest.normalizeVersion(' v01.02.03 '), '1.2.3.0');
    for (const invalid of ['', 'latest', '1.2.3.4.5', 'v1.2-beta', '1..2']) {
        assert.throws(() => manifest.normalizeVersion(invalid), /Invalid version/, invalid);
    }
});

test('versions are compared numerically', () => {
    assert.ok(manifest.compareVersions('1.10.0', '1.9.0') > 0);
    assert.ok(manifest.compareVersions('1.0.0.1', '1.0.0') > 0);
    assert.ok(manifest.compareVersions('2.0', '10.0') < 0);
    assert.equal(manifest.compareVersions('v1.2', '1.2.0.0'), 0);
});

test('meta.json describes the packaged version', () => {
    const meta = manifest.createMeta(CONFIG, { version: 'v1.4.0', changelog: '  Nouveautés  \n', timestamp: '2026-12-06T10:00:00.123Z' });
    assert.equal(meta.guid, CONFIG.guid);
    assert.equal(meta.name, 'Genres Section');
    assert.equal(meta.version, '1.4.0.0');
    assert.equal(meta.targetAbi, '12.0.0.0');
    assert.equal(meta.changelog, 'Nouveautés');
    assert.equal(meta.timestamp, '2026-12-06T10:00:00Z');
    assert.equal(meta.category, 'General');
    // Without release notes, the changelog of build.yaml is used.
    assert.equal(manifest.createMeta(CONFIG, { version: '1.0' }).changelog, CONFIG.changelog.trim());
});

test('a release is added to an empty manifest with the plugin information', () => {
    const result = manifest.updateManifest([], CONFIG, release('1.0.0'));
    assert.equal(result.length, 1);
    const plugin = result[0];
    assert.equal(plugin.guid, CONFIG.guid);
    assert.equal(plugin.name, 'Genres Section');
    assert.equal(plugin.owner, '0nano');
    assert.equal(plugin.category, 'General');
    assert.deepEqual(plugin.versions, [{
        version: '1.0.0.0',
        changelog: CONFIG.changelog.trim(),
        targetAbi: '12.0.0.0',
        sourceUrl: 'https://example.org/genres-section_1.0.0.zip',
        checksum: CHECKSUM,
        timestamp: '2026-12-06T10:00:00Z'
    }]);
});

test('versions are listed from the most recent to the oldest, whatever the release order', () => {
    let result = [];
    for (const version of ['1.0.0', '1.10.0', '1.2.0', '2.0.0', '1.9.1', '1.0.1']) {
        result = manifest.updateManifest(result, CONFIG, release(version));
    }
    assert.deepEqual(result[0].versions.map((v) => v.version),
        ['2.0.0.0', '1.10.0.0', '1.9.1.0', '1.2.0.0', '1.0.1.0', '1.0.0.0']);
});

test('publishing a version again replaces it instead of duplicating it', () => {
    let result = manifest.updateManifest([], CONFIG, release('1.0.0'));
    result = manifest.updateManifest(result, CONFIG, release('1.1.0'));
    result = manifest.updateManifest(result, CONFIG, release('v1.0.0.0', { checksum: 'ffffffffffffffffffffffffffffffff', changelog: 'Correctif' }));
    assert.deepEqual(result[0].versions.map((v) => v.version), ['1.1.0.0', '1.0.0.0']);
    assert.equal(result[0].versions[1].checksum, 'ffffffffffffffffffffffffffffffff');
    assert.equal(result[0].versions[1].changelog, 'Correctif');
});

test('the other plugins of the manifest are kept and the input is not modified', () => {
    const other = { guid: '11111111-2222-3333-4444-555555555555', name: 'Other', versions: [{ version: '3.0.0.0' }] };
    const existing = [other, { guid: CONFIG.guid.toUpperCase(), name: 'Old name', versions: [release('0.9.0')] }];
    const snapshot = JSON.stringify(existing);
    const result = manifest.updateManifest(existing, CONFIG, release('1.0.0'));
    assert.equal(JSON.stringify(existing), snapshot);
    assert.equal(result.length, 2);
    assert.deepEqual(result[0], other);
    assert.equal(result[1].name, 'Genres Section', 'the plugin information is refreshed from build.yaml');
    assert.deepEqual(result[1].versions.map((v) => v.version), ['1.0.0.0', '0.9.0']);
});

test('invalid releases are refused', () => {
    assert.throws(() => manifest.updateManifest([], CONFIG, release('1.0', { checksum: 'abc' })), /MD5/);
    assert.throws(() => manifest.updateManifest([], CONFIG, release('1.0', { url: '' })), /required/);
    assert.throws(() => manifest.updateManifest([], CONFIG, release('beta')), /Invalid version/);
    assert.throws(() => manifest.updateManifest([], {}, release('1.0')), /build.yaml/);
});

test('the command line updates a manifest file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'genres-manifest-'));
    try {
        const file = path.join(dir, 'manifest.json');
        const notes = path.join(dir, 'notes.md');
        fs.writeFileSync(notes, '## Nouveautés\n- Ajout du tri\n');
        const sink = { text: '', write(s) { this.text += s; } };
        manifest.main(['init', '--manifest', file], sink);
        assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8'))[0].versions, []);
        for (const version of ['v1.0.0', 'v1.1.0']) {
            manifest.main(['update', '--manifest', file, '--version', version, '--url', 'https://example.org/' + version + '.zip',
                '--checksum', CHECKSUM, '--changelog-file', notes, '--timestamp', '2026-12-06T10:00:00Z'], sink);
        }
        const written = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.deepEqual(written[0].versions.map((v) => v.version), ['1.1.0.0', '1.0.0.0']);
        assert.equal(written[0].versions[0].changelog, '## Nouveautés\n- Ajout du tri');
        assert.match(sink.text, /Manifest updated: 1\.1\.0\.0/);

        sink.text = '';
        manifest.main(['version', 'v3.1'], sink);
        assert.equal(sink.text, '3.1.0.0\n');
        sink.text = '';
        manifest.main(['meta', '--version', '3.1', '--timestamp', '2026-12-06T10:00:00Z'], sink);
        assert.equal(JSON.parse(sink.text).version, '3.1.0.0');
        assert.throws(() => manifest.main(['nope'], sink), /Unknown command/);
        assert.throws(() => manifest.main(['update', '--version'], sink), /Missing value/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('the manifest of the repository is valid and sorted from the most recent version', () => {
    const file = path.join(ROOT, 'manifest.json');
    const plugins = JSON.parse(fs.readFileSync(file, 'utf8'));
    const plugin = plugins.find((p) => p.guid === CONFIG.guid);
    assert.ok(plugin, 'manifest.json lists the plugin');
    assert.equal(plugin.name, CONFIG.name);
    const versions = plugin.versions.map((v) => v.version);
    const sorted = versions.slice().sort((a, b) => manifest.compareVersions(b, a));
    assert.deepEqual(versions, sorted);
    assert.equal(new Set(versions).size, versions.length);
    for (const version of plugin.versions) {
        assert.match(version.checksum, /^[0-9a-f]{32}$/);
        assert.match(version.sourceUrl, /^https:\/\//);
        assert.equal(version.targetAbi, CONFIG.targetAbi);
    }
});
