#!/usr/bin/env node
'use strict';

/**
 * Release helpers: builds the meta.json packaged with the plugin and keeps the plugin repository manifest
 * (manifest.json, the file a Jellyfin server reads when the repository is added in Dashboard > Plugins > Repositories)
 * up to date. The versions of the manifest are listed from the most recent to the oldest.
 *
 *   node scripts/manifest.js version <tag>                      prints the 4 part version of a tag (v1.2.3 -> 1.2.3.0)
 *   node scripts/manifest.js meta --version V [--changelog-file F] [--timestamp T]
 *   node scripts/manifest.js update --manifest manifest.json --version V --url U --checksum MD5
 *                                   [--changelog-file F] [--timestamp T]
 *   node scripts/manifest.js init --manifest manifest.json      creates the manifest without any version
 *
 * The plugin information (guid, name, owner, targetAbi...) comes from build.yaml.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

/**
 * Minimal reader of build.yaml: "key: value" scalars (quoted or not), folded (>) and literal (|) block scalars and
 * lists of scalars. This is all build.yaml uses, and it avoids any dependency in the release workflow.
 */
function parseBuildYaml(text) {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const result = {};
    let i = 0;
    const unquote = (value) => {
        value = value.trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            return value.slice(1, -1);
        }
        return value;
    };
    while (i < lines.length) {
        const line = lines[i];
        const match = /^([A-Za-z_][\w-]*):(.*)$/.exec(line);
        if (!match) {
            i++;
            continue;
        }
        const key = match[1];
        const rest = match[2].trim();
        i++;
        if (rest === '>' || rest === '|' || rest === '>-' || rest === '|-') {
            const block = [];
            while (i < lines.length && (lines[i].startsWith(' ') || lines[i].trim() === '')) {
                block.push(lines[i].trim());
                i++;
            }
            while (block.length && block[block.length - 1] === '') {
                block.pop();
            }
            result[key] = rest.startsWith('>')
                ? block.join('\n').split(/\n{2,}/).map((p) => p.split('\n').join(' ')).join('\n')
                : block.join('\n');
        } else if (rest === '') {
            const items = [];
            while (i < lines.length && /^\s*- /.test(lines[i])) {
                items.push(unquote(lines[i].replace(/^\s*- /, '')));
                i++;
            }
            result[key] = items;
        } else {
            result[key] = unquote(rest);
        }
    }
    return result;
}

function readBuildConfig(file) {
    return parseBuildYaml(fs.readFileSync(file || path.join(ROOT, 'build.yaml'), 'utf8'));
}

/**
 * Turns a tag or a version (v1.2, 1.2.3, v1.2.3.4) into the 4 part version used by Jellyfin (1.2.0.0, 1.2.3.0...).
 */
function normalizeVersion(value) {
    const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?$/.exec(String(value || '').trim());
    if (!match) {
        throw new Error('Invalid version: "' + value + '" (expected v1.2.3 or 1.2.3.4)');
    }
    return [1, 2, 3, 4].map((n) => String(parseInt(match[n] || '0', 10))).join('.');
}

function compareVersions(a, b) {
    const pa = normalizeVersion(a).split('.').map(Number);
    const pb = normalizeVersion(b).split('.').map(Number);
    for (let i = 0; i < 4; i++) {
        if (pa[i] !== pb[i]) {
            return pa[i] - pb[i];
        }
    }
    return 0;
}

function timestampOf(value) {
    return (value ? new Date(value) : new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function cleanChangelog(changelog, config) {
    const text = (changelog === undefined || changelog === null ? config.changelog || '' : changelog).trim();
    return text;
}

/**
 * The meta.json packaged next to the assembly (same content as the one produced by JPRM).
 */
function createMeta(config, options) {
    return {
        category: config.category || 'General',
        changelog: cleanChangelog(options.changelog, config),
        description: (config.description || '').trim(),
        guid: config.guid,
        name: config.name,
        overview: config.overview || '',
        owner: config.owner || '',
        targetAbi: config.targetAbi,
        timestamp: timestampOf(options.timestamp),
        version: normalizeVersion(options.version),
        status: 'Active',
        autoUpdate: true,
        imagePath: '',
        assemblies: []
    };
}

function createPluginEntry(config) {
    return {
        guid: config.guid,
        name: config.name,
        description: (config.description || '').trim(),
        overview: config.overview || '',
        owner: config.owner || '',
        category: config.category || 'General',
        imageUrl: config.imageUrl || '',
        versions: []
    };
}

/**
 * Adds (or replaces) a version of the plugin in a repository manifest and returns the new manifest. The plugin
 * information is refreshed from build.yaml, the other plugins of the manifest are kept and the versions are sorted
 * from the most recent to the oldest.
 */
function updateManifest(manifest, config, release) {
    if (!config.guid || !config.name || !config.targetAbi) {
        throw new Error('build.yaml must define guid, name and targetAbi');
    }
    if (!release.url || !release.checksum) {
        throw new Error('The release url and checksum are required');
    }
    if (!/^[0-9a-f]{32}$/i.test(release.checksum)) {
        throw new Error('The checksum must be an MD5 hash: ' + release.checksum);
    }
    const plugins = Array.isArray(manifest) ? manifest.map((p) => Object.assign({}, p)) : [];
    const guid = config.guid.toLowerCase();
    let index = plugins.findIndex((p) => String(p.guid || '').toLowerCase() === guid);
    const fresh = createPluginEntry(config);
    if (index < 0) {
        plugins.push(fresh);
        index = plugins.length - 1;
    }
    const plugin = Object.assign({}, plugins[index], fresh, { versions: (plugins[index].versions || []).slice() });

    const version = normalizeVersion(release.version);
    const entry = {
        version: version,
        changelog: cleanChangelog(release.changelog, config),
        targetAbi: config.targetAbi,
        sourceUrl: release.url,
        checksum: release.checksum.toLowerCase(),
        timestamp: timestampOf(release.timestamp)
    };
    plugin.versions = plugin.versions.filter((v) => normalizeVersion(v.version) !== version);
    plugin.versions.push(entry);
    plugin.versions.sort((a, b) => compareVersions(b.version, a.version));
    plugins[index] = plugin;
    return plugins;
}

function initManifest(manifest, config) {
    const plugins = Array.isArray(manifest) ? manifest.slice() : [];
    const guid = config.guid.toLowerCase();
    if (!plugins.some((p) => String(p.guid || '').toLowerCase() === guid)) {
        plugins.push(createPluginEntry(config));
    }
    return plugins;
}

function toJson(value) {
    return JSON.stringify(value, null, 2) + '\n';
}

function readJson(file, fallback) {
    if (!fs.existsSync(file)) {
        return fallback;
    }
    const text = fs.readFileSync(file, 'utf8').trim();
    return text ? JSON.parse(text) : fallback;
}

function parseArgs(argv) {
    const options = { _: [] };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg.startsWith('--')) {
            const key = arg.slice(2).replace(/-([a-z])/g, (m, c) => c.toUpperCase());
            if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
                throw new Error('Missing value for ' + arg);
            }
            options[key] = argv[++i];
        } else {
            options._.push(arg);
        }
    }
    return options;
}

function main(argv, out) {
    out = out || process.stdout;
    const options = parseArgs(argv);
    const command = options._[0];
    const config = readBuildConfig(options.buildYaml);
    const changelog = options.changelogFile ? fs.readFileSync(options.changelogFile, 'utf8') : undefined;
    switch (command) {
        case 'version':
            out.write(normalizeVersion(options._[1]) + '\n');
            return;
        case 'meta':
            out.write(toJson(createMeta(config, { version: options.version, changelog, timestamp: options.timestamp })));
            return;
        case 'update': {
            const file = options.manifest || path.join(ROOT, 'manifest.json');
            const manifest = updateManifest(readJson(file, []), config, {
                version: options.version,
                url: options.url,
                checksum: options.checksum,
                changelog,
                timestamp: options.timestamp
            });
            fs.writeFileSync(file, toJson(manifest));
            out.write('Manifest updated: ' + normalizeVersion(options.version) + '\n');
            return;
        }
        case 'init': {
            const file = options.manifest || path.join(ROOT, 'manifest.json');
            fs.writeFileSync(file, toJson(initManifest(readJson(file, []), config)));
            return;
        }
        default:
            throw new Error('Unknown command: ' + command + ' (version, meta, update or init)');
    }
}

module.exports = {
    parseBuildYaml,
    readBuildConfig,
    normalizeVersion,
    compareVersions,
    createMeta,
    updateManifest,
    initManifest,
    main
};

if (require.main === module) {
    try {
        main(process.argv.slice(2));
    } catch (error) {
        console.error(error.message);
        process.exit(1);
    }
}
