'use strict';
// Scenarios for the icon loader (see icons-harness.cjs). Each: { steps, net?, caches..., flags }.
// A step is { msg } (sent to the loader; the harness waits for its reply unless wait: false) or { advance: ms }.
const INIT = { msg: { op: 'init', origin: 'https://game.test' } };
let n = 0;
const blob = (path, extra = {}) => ({ msg: { op: 'blob', id: 'r' + ++n, path }, ...extra });
const json = (path, extra = {}) => ({ msg: { op: 'json', id: 'r' + ++n, path }, ...extra });
const ICONS = '/assets/packs/icons-001-aaaaaaaaaaaa.bin', DATA = '/assets/packs/data-001-bbbbbbbbbbbb.bin', MAN = '/assets/packs/manifest.json';
const S = {};

S['basics'] = { steps: [INIT, blob('icon/skill/a.png'), blob('ICON/Skill/A.png'), json('/assets/data/levelData.json'), json('/assets/x.json'), { msg: { op: 'nope', id: 'r' + ++n, path: 'icon/item/b.png' } },
  blob('/assets/data/skillData.json'), blob('icon/item/b.png'), json('/assets/text/textdataname.en.json'), json('/assets/data/skillData.json'), { msg: { op: 'blob', id: 'r' + ++n } }, { msg: {} }, { msg: null }] };
S['init sets the origin'] = { steps: [{ msg: { op: 'init' } }, blob('icon/skill/a.png'), { msg: { op: 'init', origin: 'https://game.test' } }, blob('icon/item/b.png')] };
S['missing, then a newer manifest'] = { steps: [INIT, blob('icon/none.png'), { advance: 121000 }, blob('icon/none2.png'), { advance: 121000 }, blob('icon/new.png')],
  net: { [MAN]: [null, null, { addAsset: { path: 'icon/new.png', packPath: ICONS, offset: 0, length: 44, sha256: '' } }] } };
S['missing within two minutes of the manifest'] = { steps: [INIT, blob('icon/none.png'), { advance: 119000 }, blob('icon/none.png'), { advance: 2000 }, blob('icon/none.png')] };
S['checksum and length mismatches'] = { steps: [INIT, blob('icon/item/bad.png'), { advance: 40000 }, blob('icon/item/short.png')] };
S['packs republished under a new name'] = { steps: [INIT, blob('icon/item/b.png')], net: { [ICONS]: [{ status: 404 }, { status: 404 }], [MAN]: [null, 'swapPack'] } };
for (const st of [404, 410, 416]) S['stale pack ' + st] = { steps: [INIT, blob('icon/item/b.png')], net: { [ICONS]: [{ status: st }] } };
S['server errors back off'] = { steps: [INIT, blob('icon/item/b.png')], net: { [ICONS]: [{ status: 500 }, { status: 502 }, { status: 503 }, { status: 500 }] } };
S['server errors then success'] = { steps: [INIT, blob('icon/item/b.png')], net: { [ICONS]: [{ status: 500 }, null, { status: 503 }] } };
S['other http errors'] = { steps: [INIT, blob('icon/item/b.png')], net: { [ICONS]: [{ status: 403 }] } };
S['timeouts'] = { steps: [INIT, blob('icon/item/b.png')], net: { [ICONS]: [null, 'hang'] } };
S['header timeout'] = { steps: [INIT, blob('icon/item/b.png')], net: { [ICONS]: ['hang'] } };
S['network errors'] = { steps: [INIT, blob('icon/item/b.png'), blob('icon/skill/a.png')], net: { [ICONS]: ['network', null, 'network', 'throwString', 'network', 'network', 'network'] } };
S['manifest fails three ways'] = { steps: [INIT, blob('icon/item/b.png'), blob('icon/item/b.png')], net: { [MAN]: ['badjson', 'noassets', 'network', null] } };
S['manifest null and hang'] = { steps: [INIT, blob('icon/item/b.png')], net: { [MAN]: ['nullbody', 'hang', { status: 500 }] } };
S['range answered with the whole file'] = { steps: [INIT, blob('icon/item/b.png')], net: { [ICONS]: [null, 'full200'] } };
S['short range'] = { steps: [INIT, blob('icon/item/b.png')], net: { [ICONS]: [null, 'short', null, null] } };
S['bad pack headers'] = { steps: [INIT, blob('icon/badmagic.png'), { advance: 31000 }, blob('icon/bighead.png')] };
S['unknown stored encoding'] = { steps: [INIT, blob('icon/odd.png')] };
S['transport copies'] = { steps: [INIT, blob('icon/tp.png'), blob('icon/transportonly.png'), json('/assets/text/textdataname.en.json')], net: { '/assets/t/only.gz': ['network', 'network', 'network', 'network', 'network', 'network'] } };
S['transport fails, pack serves'] = { steps: [INIT, json('/assets/text/textdataname.en.json')], net: { '/assets/t/textdataname.en.json.gz': [{ status: 500 }] } };
S['game caches'] = { gameCacheExists: true, steps: [INIT, blob('icon/cached.png'), blob('icon/skill/a.png'), blob('icon/item/b.png')],
  gameCache: [['$ORIGIN/assets/.verified/$sha:smallpack', '$pack:small'], ['$ORIGIN/assets/.verified/$sha:A', '$member:A'], ['$ORIGIN/assets/.verified/$sha:b', 'wrong bytes']] };
S['game cache missing'] = { gameCacheExists: false, steps: [INIT, blob('icon/cached.png')], gameCache: [['$ORIGIN/assets/.verified/$sha:smallpack', '$pack:small']] };
S['own cache wrong content'] = { steps: [INIT, blob('icon/skill/a.png'), blob('icon/item/b.png')], ownCache: [['$sha:A', 'not the icon'], ['$sha:b', '$member:b']] };
S['no Cache Storage'] = { noCaches: true, steps: [INIT, blob('icon/skill/a.png'), blob('icon/skill/a.png')] };
S['Cache Storage refuses'] = { openThrows: true, steps: [INIT, blob('icon/skill/a.png'), blob('icon/skill/a.png')] };
S['no gzip support'] = { noGunzip: true, steps: [INIT, json('/assets/data/levelData.json'), blob('/assets/data/skillData.json'), blob('icon/skill/a.png')] };
S['six requests at a time'] = { latency: 100, steps: [INIT, blob('icon/many/0.png'), ...Array.from({ length: 9 }, (_, i) => blob('icon/many/' + (i + 1) + '.png', { wait: false })), { advance: 2000 }] };
S['concurrent stale requests share one manifest'] = { latency: 50, steps: [INIT, blob('icon/skill/a.png'), { advance: 40000 }, blob('icon/item/b.png', { wait: false }), blob('icon/item/bad.png', { wait: false }), { advance: 20000 }, blob('icon/item/short.png'), { advance: 40000 }] ,
  net: { [ICONS]: [null, null, null, { status: 404 }, { status: 404 }] } };
S['pruning the own cache'] = { fillOwn: 6010, steps: [INIT, ...Array.from({ length: 52 }, (_, i) => blob('icon/many/' + i + '.png')), { advance: 25000 }] };
S['small own cache is not pruned'] = { fillOwn: 10, steps: [INIT, ...Array.from({ length: 52 }, (_, i) => blob('icon/many/' + i + '.png')), { advance: 25000 }] };

const ALLOWED = ['/assets/data/levelData.json', '/assets/data/cosPresentation.json', '/assets/data/skillData.json', '/assets/text/textdataname.en.json', '/assets/data/missionPresentation.json', '/assets/data/questData.json', '/assets/data/npcpos.json', '/assets/char/roster.json', '/assets/npc/manifest.json'];
S['every allowed json path'] = { steps: [INIT, ...ALLOWED.map(p => json(p)), json('/assets/data/LevelData.json'), json('assets/data/levelData.json')] };
S['gz files'] = { steps: [INIT, blob('/assets/data/skillData.json.gz'), blob('icon/z.png'), blob('icon/z.png.gz')] };
S['transport length mismatch'] = { steps: [INIT, blob('icon/tlen.png')] };
S['manifest null three times'] = { steps: [INIT, blob('icon/item/b.png')], net: { '/assets/packs/manifest.json': ['nullbody', 'nullbody', 'nullbody'] } };
S['big cached pack is not used'] = { gameCacheExists: true, smallPackBytes: 5000000, steps: [INIT, blob('icon/cached.png')], gameCache: [['$ORIGIN/assets/.verified/$sha:smallpack', '$pack:small']] };
S['a later stale request reuses the newer manifest'] = { steps: [INIT, blob('icon/cached.png', { wait: false }), blob('icon/item/bad.png', { wait: false }), { advance: 60000 }],
  net: { '/assets/packs/small-001-cccccccccccc.bin': [null, { status: 404, delay: 40000 }] } };
S['pruning happens 20 s after the 50th new icon'] = { fillOwn: 6010, steps: [INIT, ...Array.from({ length: 50 }, (_, i) => blob('icon/many/' + i + '.png')), { advance: 15000 }, blob('icon/many/50.png'), { advance: 10000 }, blob('icon/many/51.png')] };
module.exports = { scenarios: S };
