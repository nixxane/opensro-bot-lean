'use strict';
// Scenarios for the Wardrobe core (see wardrobe-harness.cjs).
const { tf } = require('./wardrobe-harness.cjs');
const LOCAL = 100;
const HEAD = tf(1, 3), CHEST = tf(3, 3), LCHEST = tf(3, 2), SWORD = tf(2, 6), BOW = tf(6, 6), SHIELD = tf(1, 4), ARROWS = tf(9, 4) & ~32, TRADER = tf(1, 7), NOJOB = tf(0, 7);
const inv = (o = {}) => [
  { slot: 0, refObjId: 1001, typeFlags: HEAD, plus: 2, variance: '123', magic: [1], magicReferences: [2] },
  { slot: 1, refObjId: 1002, typeFlags: CHEST | 1, plus: 0 },
  { slot: 6, refObjId: 2001, typeFlags: SWORD, plus: 5, variance: '9' },
  { slot: 7, refObjId: 2101, typeFlags: SHIELD, plus: 300 },
  { slot: 8, refObjId: 3001, typeFlags: TRADER },
  { slot: 13, refObjId: 77, typeFlags: 236 | 2048, quantity: 4 },
  ...(o.extra || []),
];
const gp = (o = {}) => ({ localGid: LOCAL, inventory: inv(o), avatarInventory: [{ slot: 0, refObjId: 4001, typeFlags: 4000 }], ...o.gp });
const me = (o = {}) => ({ gid: LOCAL, kind: 'local-player', refObjId: 9001, avatars: [{ slot: 0, refObjId: 4001, typeFlags: ((1 << 11) | 1708) }, { slot: 2, refObjId: 4003, typeFlags: ((3 << 11) | 1708) }], ...o });
const ents = (o = {}) => [me(o.me), { gid: 400, kind: 'cos', ownerGid: LOCAL, tidWord: 3 << 11, refObjId: 8004 }, { gid: 401, kind: 'cos', ownerGid: LOCAL, tidWord: 4 << 11, refObjId: 8007 },
  { gid: 402, kind: 'cos', ownerGid: 999, tidWord: 3 << 11, refObjId: 8004 }, { gid: 403, kind: 'cos', ownerGid: 0, tidWord: 1 << 11, refObjId: 9010 },
  { gid: 300, kind: 'player', equipment: [{ refObjId: 2006, typeFlags: tf(7, 6) | 1 }, { refObjId: 1101, typeFlags: tf(1, 11) }], avatars: [{ refObjId: 4004, typeFlags: (4 << 11) | 1708 }] }, ...(o.extra || [])];
const LOAD = [{ gp: gp(), ents: ents(), cfg: { on: true }, call: ['WdData.load'], data: true }];
const BODY = [...LOAD, { set: [['Wardrobe.body', 'CH_M']], label: 'body' }];
const S = {};

S['helpers'] = [
  ...[0, 1, 2, 3, 4, -1].map(n => ({ call: ['wd.wdAvatarName', n] })),
  ...['ÄbC', null, 5, 'x Y'].map(v => ({ call: ['wd.wdFold', v] })),
  ...[tf(1, 7), tf(2, 7), tf(3, 7), tf(4, 7), tf(5, 7), tf(0, 7), tf(1, 6), TRADER | 1, TRADER | 2, 0, -1].map(v => ({ call: ['wd.wdJobMode', v] })),
  ...['SWORD', 'BLADE', 'SPEAR', 'TBLADE', 'BOW', 'EUSWORD', 'TSWORD', 'AXE', 'DARKSTAFF', 'TSTAFF', 'CROSSBOW', 'DAGGER', 'HARP', 'STAFF', 'FORT', 'SHIELD', 'ODD', '', null].map(k => ({ call: ['wd.wdKindName', k] })),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, -1].map(s => ({ call: ['wd.wdSlotName', s] })),
  ...[SWORD, -1, 2 ** 33 + 5000, 'x', 1.5e4].map(v => ({ call: ['wd.wdTid4', v] })),
];
S['catalogue'] = [
  { call: ['WdData.ready'] }, { call: ['WdData.rowsFor', 'CH_M'] }, ...LOAD, { call: ['WdData.load'] }, { call: ['WdData.ready'] },
  { call: ['WdData.rowsFor', 'CH_M'] }, { call: ['WdData.rowsFor', 'CH_M'] }, { call: ['WdData.rowsFor', 'EU_W'] }, { call: ['WdData.rowsFor', ''] }, { call: ['WdData.rowsFor', 'XX'] },
  ...[9001, 9002, 9003, 9004, 9010, 0, undefined].map(m => ({ call: ['WdData.bodyOf', m] })),
  ...[1001, 1007, 1009, 1010, 1011, 1013, 1101, 1102, 2001, 2002, 2006, 2007, 2013, 2101, 2102, 3001, 3002, 3004, 3005, 4001, 4004, 5003].map(id => ({ call: ['WdData.classKey', { $row: id }] })),
  ...[1001, 1003, 1005, 1010, 1011, 1013, 1101, 1102, 2001, 2003, 2006, 2007, 2009, 2010, 2011, 2012, 2013, 2015, 2016, 2101, 2102, 3001, 3003, 3004, 3005, 4001, 4002, 4004, 5003].map(id => ({ call: ['WdData.formulaTf', { $row: id }] })),
  { call: ['WdData.classKey', null] }, { call: ['WdData.formulaTf', null] },
  ...['COS_C_HORSE_01', 'COS_C_CAMEL_02', 'COS_P_FOX', 'COS_P_RAVEN_LONG_NAME_03', 'PLAIN_CODE', 'COS_T_DONKEY'].map(c => ({ call: ['WdData.nameOf', c] })),
];
S['catalogue failures'] = [
  { assets: { mode: 'fail' }, cfg: { on: true }, call: ['WdData.load'], data: true }, { call: ['WdData.load'] }, { advance: 29000, call: ['WdData.load'] }, { call: ['WdData.load', true] },
  { assets: { mode: 'bad' }, advance: 31000, call: ['WdData.load'], data: true }, { assets: { mode: 'ok' }, advance: 31000, call: ['WdData.load'], data: true },
];
S['pets'] = [
  { assets: { petMode: 'empty' }, cfg: { on: true }, call: ['WdData.load'], data: true }, { call: ['WdData.loadPets'] }, { advance: 10000, call: ['WdData.loadPets'] },
  { assets: { petMode: 'fail' }, advance: 31000, call: ['WdData.loadPets'] }, { call: ['WdData.loadPets', true] }, { assets: { petMode: 'ok' }, call: ['WdData.loadPets', true], data: true }, { call: ['WdData.loadPets', true] },
];
S['pets before the catalogue'] = [{ call: ['WdData.loadPets', true] }];
S['outfit state'] = [
  { cfg: { on: false, eq: [], av: 'x', pet: null, presets: [] }, call: ['Wardrobe.cfg'] }, { call: ['Wardrobe.active'] }, ...LOAD, { call: ['Wardrobe.active'] },
  { set: [['Wardrobe.body', 'CH_M']], call: ['Wardrobe.active'] }, { cfgSet: [['on', true]], call: ['Wardrobe.active'] },
  { call: ['Wardrobe.hasOverrides'] }, { cfgSet: [['hideAvatars', 1]], call: ['Wardrobe.hasOverrides'] }, { cfgSet: [['hideAvatars', 0], ['pet', { atk: 0, pick: 8004, mount: 0 }]], call: ['Wardrobe.hasOverrides'] },
  { cfgSet: [['pet', { atk: 0, pick: 0, mount: 0 }], ['av', { 2: { hide: true } }]], call: ['Wardrobe.hasOverrides'] }, { call: ['Wardrobe.hasOverrides', { eq: { 1: {} }, av: {}, pet: {} }] },
  { call: ['Wardrobe.outfit'] }, { call: ['Wardrobe.petKey'] }, { call: ['Wardrobe.snapshot'] },
  { call: ['Wardrobe.useOutfit', { eq: { 0: { ref: 1001 } }, av: null, pet: { atk: '8004', pick: -5, mount: 1e12 }, hideAvatars: 'yes' }] }, { call: ['Wardrobe.petKey'] },
  { call: ['Wardrobe.useOutfit', null] }, { call: ['Wardrobe.useOutfit', { eq: [1], pet: 'x' }] },
  ...[[0, 1001], [0, 1101], [1, 1001], [0, '1007'], [0, 0], [6, 2001], [6, 2006], [7, 2101], [8, 3001], [0, 9999]].map(([s, r]) => ({ call: ['Wardrobe.validEq', s, r] })),
  ...[[0, 4001], [0, 4005], [1, 4002], [2, 4003], [3, 4004], [1, 4001], [0, null]].map(([s, r]) => ({ call: ['Wardrobe.validAv', s, r] })),
];
S['learned type flags'] = [
  ...BODY, { call: ['Wardrobe.tfFor', { $row: 2006 }] }, { call: ['Wardrobe.learn'] }, { call: ['Wardrobe.learn'] }, { call: ['Wardrobe.tfFor', { $row: 2006 }] }, { call: ['Wardrobe.tfFor', { $row: 1101 }] },
  { call: ['Wardrobe.tfFor', { $row: 1002 }] }, { call: ['Wardrobe.tfFor', { $row: 4004 }] }, { call: ['Wardrobe.tfFor', { $row: 3004 }] },
  { gp: { localGid: LOCAL, inventory: [null, { refObjId: 1.5, typeFlags: 1 }, { refObjId: 2003, typeFlags: 'x' }, { refObjId: 2003, typeFlags: BOW + 100 }], avatarInventory: 'no' }, ents: [{ gid: 1, equipment: [null], avatars: 'x' }, null], call: ['Wardrobe.learn'] },
];
S['learn before the catalogue'] = [{ gp: gp(), ents: ents(), call: ['Wardrobe.learn'] }];
S['what the game sees: equipment'] = [
  ...BODY,
  { call: ['Wardrobe.buildInv', { $inv: 1 }] }, { call: ['Wardrobe.eqPlan', { $inv: 1 }] },
  { cfgSet: [['eq', { 0: { ref: 1007 }, 1: { ref: 1010 }, 6: { ref: 2002, plus: 9 }, 7: { hide: true }, 8: { hide: true } }]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { call: ['Wardrobe.eqPlan', { $inv: 1 }] },
  { cfgSet: [['realAnim', true]], call: ['Wardrobe.buildInv', { $inv: 1 }] }, { cfgSet: [['eq', { 6: { ref: 2014 } }]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { cfgSet: [['eq', { 6: { ref: 2003 } }], ['realAnim', true]], call: ['Wardrobe.buildInv', { $inv: 1 }] }, { cfgSet: [['realAnim', false]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { cfgSet: [['eq', { 6: { plus: 11 }, 7: { plus: 300 } }]], call: ['Wardrobe.buildInv', { $inv: 1 }] }, { cfgSet: [['eq', { 6: { plus: 5 }, 7: { plus: '255' } }]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { cfgSet: [['eq', { 6: { plus: 'x' }, 0: { plus: 3 } }]], call: ['Wardrobe.buildInv', { $inv: 1 }] }, { cfgSet: [['eq', { 6: { ref: 2001 }, 0: { ref: 1001 } }]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { cfgSet: [['eq', { 6: { ref: 2001, plus: 1 } }]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { cfgSet: [['eq', { 2: { ref: 1003 }, 3: { ref: 1004 }, 4: { ref: 1101 }, 5: { ref: 1006 }, 1: { ref: 2001 } }]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { cfgSet: [['phantom', true]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { gp: { localGid: LOCAL, inventory: [{ slot: 13, refObjId: 77 }, { slot: 1, refObjId: 1010, typeFlags: LCHEST }, 'junk', { slot: 6.5 }] }, cfgSet: [['eq', { 0: { ref: 1001 }, 6: { ref: 2003, plus: 4 }, 7: { ref: 2103 }, 8: { ref: 3002 }, 5: { ref: 1006 } }], ['realAnim', true]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { cfgSet: [['phantom', false]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { gp: { localGid: LOCAL, inventory: [{ slot: 7, refObjId: 50, typeFlags: ARROWS }, { slot: 8, refObjId: 51, typeFlags: tf(5, 7) }, { slot: 6, refObjId: 52, typeFlags: 236 }] }, cfgSet: [['eq', { 7: { ref: 2101, plus: 2 }, 8: { ref: 3001 }, 6: { ref: 2001 } }]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { cfgSet: [['eq', { 7: { hide: true }, 8: { hide: true }, 6: { hide: true }, 2: { hide: true } }]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { cfgSet: [['on', false]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  ...[HEAD, LCHEST, tf(1, 11), SWORD, SHIELD, ARROWS, TRADER, tf(1, 5), 236, 0].map(v => ({ call: ['Wardrobe.groupOf', v] })), ...[0, 5, 6, 7, 8].map(s => ({ call: ['Wardrobe.slotGroup', s] })),
  { call: ['Wardrobe.weaponTf', { $row: 2002 }, null] }, { call: ['Wardrobe.weaponTf', { $row: 2002 }, BOW] }, { cfgSet: [['on', true], ['realAnim', true]], call: ['Wardrobe.weaponTf', { $row: 2002 }, BOW] },
  { call: ['Wardrobe.weaponTf', { $row: 2002 }, tf(3, 6)] }, { call: ['Wardrobe.weaponTf', { $row: 2013 }, SWORD] }, { call: ['Wardrobe.weaponTf', { $row: 2007 }, null] },
  { call: ['Wardrobe.standIn', 0, { $row: 1007 }, 300, null, null] }, { call: ['Wardrobe.standIn', 3, { $row: 1004 }, 4, { typeFlags: tf(1, 10) }, { variance: '5', magic: [9], magicReferences: 'no' }] },
  { call: ['Wardrobe.standIn', 8, { $row: 3004 }, 0, null, null] }, { call: ['Wardrobe.standIn', 7, { $row: 2102 }, 1, null, null] }, { call: ['Wardrobe.standIn', 6, { $row: 2013 }, 1, null, { typeFlags: SHIELD }] },
];
S['what the game sees: avatars'] = [
  ...BODY, { call: ['Wardrobe.buildAv', [{ refObjId: 4001, typeFlags: 1 }]] },
  { cfgSet: [['av', { 0: { ref: 4005 }, 1: { ref: 4002 }, 2: { hide: true }, 3: 'x' }]], call: ['Wardrobe.buildAv', [{ refObjId: 4001, typeFlags: (1 << 11) | 1708 }, { refObjId: 4003, typeFlags: 5 }, { refObjId: 999, typeFlags: (3 << 11) | 1708 }, { refObjId: 998, typeFlags: (4 << 11) | 1708 }, null]] },
  { cfgSet: [['av', { 0: { ref: 4001 } }]], call: ['Wardrobe.learn'] }, { call: ['Wardrobe.buildAv', []] }, { cfgSet: [['hideAvatars', true]], call: ['Wardrobe.buildAv', [{ refObjId: 4001 }]] },
  ...[0, 1, 2, 3].map(s => ({ call: ['Wardrobe.avTf', s] })), { call: ['Wardrobe.avSlotOf', { refObjId: 4004 }] }, { call: ['Wardrobe.avSlotOf', { refObjId: 1, typeFlags: 3 << 11 }] }, { call: ['Wardrobe.avSlotOf', null] },
];
S['rewriters, pets and in-place updates'] = [
  ...LOAD, { cfgSet: [['eq', { 0: { ref: 1007 } }], ['av', { 1: { ref: 4002 } }], ['pet', { atk: 8001, pick: 8004, mount: 9011 }]] },
  { call: ['Wardrobe.onGameplay', null] }, { call: ['Wardrobe.onGameplay', { inventory: 'x' }] }, { call: ['Wardrobe.onGameplay', { tag: 1, inventory: [{ slot: 0, refObjId: 1001, typeFlags: HEAD }] }] },
  { call: ['Wardrobe.onEntity', { kind: 'local-player', refObjId: 9001, avatars: [{ refObjId: 4001, typeFlags: (1 << 11) | 1708 }] }] },
  { call: ['Wardrobe.onEntity', { kind: 'local-player', refObjId: 9001 }] }, { call: ['Wardrobe.onEntity', { kind: 'player', refObjId: 9001 }] }, { call: ['Wardrobe.onEntity', null] },
  { call: ['Wardrobe.onEntity', { $ent: 400 }] }, { call: ['Wardrobe.onEntity', { $ent: 401 }] }, { call: ['Wardrobe.onEntity', { $ent: 402 }] },
  { ents: ents({ me: { mountedOn: 403 } }), call: ['Wardrobe.onEntity', { $ent: 403 }] }, { call: ['Wardrobe.petLook', { gid: 403, kind: 'cos', tidWord: 2 << 11, refObjId: 9010 }] },
  { cfgSet: [['pet', { atk: 8002, pick: 8004, mount: 1 }]], call: ['Wardrobe.onEntity', { $ent: 400 }] }, { call: ['Wardrobe.onEntity', { $ent: 401 }] }, { call: ['Wardrobe.onEntity', { $ent: 403 }] },
  { call: ['Wardrobe.myCos'] }, { cfgSet: [['eq', { 0: { ref: 1008 } }]], call: ['Wardrobe.applyNow'] }, { call: ['Wardrobe.applySoon'] }, { call: ['Wardrobe.applySoon'] }, { advance: 40, flush: true, label: 'timer' },
  { call: ['Wardrobe.onEntity', { kind: 'local-player', refObjId: 9002, avatars: [] }] }, { call: ['Wardrobe.rebuildInv'] },
  { label: 'display gameplay', call: ['Display.applyGameplay', { inventory: [{ slot: 0, refObjId: 1001, typeFlags: HEAD }] }] }, { call: ['Display.apply', { kind: 'cos', gid: 400, ownerGid: LOCAL, tidWord: 3 << 11, refObjId: 1 }] },
  { cfgSet: [['on', false]], call: ['Wardrobe.petLook', { $ent: 400 }] },
];
S['actions'] = [
  ...BODY, { set: [['Wardrobe.view.slot', 'e0']], call: ['Wardrobe.pick', { $row: 1007 }] }, { call: ['Wardrobe.pick', { $row: 1007 }] }, { cfgSet: [['eq', { 0: { hide: true } }]], call: ['Wardrobe.pick', { $row: 1007 }] },
  { set: [['Wardrobe.view.slot', 'a1']], call: ['Wardrobe.pick', { $row: 4002 }] }, { call: ['Wardrobe.pick', { $row: 4002 }] }, { set: [['Wardrobe.view.slot', 'p3']], call: ['Wardrobe.pick', { $row: 4002 }] },
  { call: ['Wardrobe.setPet', 'atk', 8001] }, { call: ['Wardrobe.setPet', 'atk', 8001] }, { call: ['Wardrobe.setPet', 'mount', 0] }, { ents: [me()], call: ['Wardrobe.setPet', 'pick', 8004] },
  { ents: ents(), cfgSet: [['eq', { 1: { ref: 1010 } }], ['av', { 0: { hide: true } }]], call: ['Wardrobe.resetSlot', 'e1'] }, { call: ['Wardrobe.resetSlot', 'a0'] }, { call: ['Wardrobe.resetSlot', 'p4'] },
  { call: ['Wardrobe.resetSlot', 'p3'] }, { call: ['Wardrobe.resetSlot', 'pm'] }, { call: ['Wardrobe.resetSlot', 'x'] },
  { call: ['Wardrobe.toggleHide', 'e8'] }, { call: ['Wardrobe.toggleHide', 'e6'] }, { call: ['Wardrobe.toggleHide', 'e6'] }, { call: ['Wardrobe.toggleHide', 'e2'] }, { call: ['Wardrobe.toggleHide', 'a3'] }, { call: ['Wardrobe.toggleHide', 'a3'] },
  { gp: { localGid: LOCAL, inventory: [] }, call: ['Wardrobe.toggleHide', 'e6'] }, { call: ['Wardrobe.toggleHide', 'p3'] },
  { call: ['Wardrobe.resetAll'] }, { call: ['Wardrobe.undo'] }, { call: ['Wardrobe.undo'] }, { cfg: { on: true }, call: ['Wardrobe.resetAll'] }, { call: ['Wardrobe.undo'] },
  { gp: gp(), call: ['Wardrobe.randomize'] }, { call: ['Wardrobe.randomize'] }, { gp: { localGid: LOCAL, inventory: [{ slot: 7, refObjId: 50, typeFlags: ARROWS }] }, call: ['Wardrobe.randomize'] }, { call: ['Wardrobe.randomize'] },
  { set: [['Wardrobe.body', 'XX']], call: ['Wardrobe.randomize'] }, { set: [['Wardrobe.body', 'CH_M']], label: 'body back' },
  { call: ['Wardrobe.applySet'] }, { set: [['Wardrobe.setOpt', { deg: 5, cls: 'HEAVY', sox: 0, weapon: 'SWORD', shield: true, plus: 300 }]], call: ['Wardrobe.applySet'] },
  { set: [['Wardrobe.setOpt', { deg: 5, cls: 'HEAVY', sox: 2, weapon: 'BLADE', shield: false, plus: 'x' }]], call: ['Wardrobe.applySet'] },
  { set: [['Wardrobe.setOpt', { deg: 7, cls: 'LIGHT', sox: 0, weapon: 'BOW', shield: true, plus: 3 }]], call: ['Wardrobe.applySet'] },
  { set: [['Wardrobe.setOpt', { deg: 9, cls: 'CLOTHES', sox: 0, weapon: '', shield: false, plus: 0 }]], call: ['Wardrobe.applySet'] },
  { call: ['Wardrobe.bestRow', [], 0, null] },
  { call: ['Wardrobe.savePreset', '  Mine  '] }, { call: ['Wardrobe.savePreset', ''] }, { call: ['Wardrobe.savePreset', '__proto__'] }, { call: ['Wardrobe.savePreset', 'constructor'] }, { call: ['Wardrobe.savePreset', 'x'.repeat(40)] },
  { cfgSet: [['presets', Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['p' + i, { eq: {} }]))]], call: ['Wardrobe.savePreset', 'one more'] }, { call: ['Wardrobe.savePreset', 'p3'] },
  { call: ['Wardrobe.loadPreset', 'p3'] }, { call: ['Wardrobe.loadPreset', 'missing'] }, { call: ['Wardrobe.loadPreset', 'toString'] }, { call: ['Wardrobe.deletePreset', 'p3'] }, { call: ['Wardrobe.deletePreset', 'nope'] },
  ...[0, 6, 9].map(s => ({ call: ['Wardrobe.realEq', s] })), ...[0, 1, 2].map(s => ({ call: ['Wardrobe.realAv', s] })), { call: ['Wardrobe.ensureEq', 4] }, { call: ['Wardrobe.tidyEq', 4] },
];
S['tick'] = [
  { gp: gp(), ents: ents(), cfg: { on: true }, call: ['Wardrobe.tick'] }, { cfgSet: [['eq', { 0: { ref: 1 } }]], call: ['Wardrobe.tick'] }, { set: [['World.phase', 'teleporting']], call: ['Wardrobe.tick'] },
  { set: [['World.phase', 'world']], cfgSet: [['on', false]], call: ['Wardrobe.tick'] },
  { cfgSet: [['on', true]], call: ['WdData.load'] }, { call: ['Wardrobe.tick'] }, { call: ['Wardrobe.tick'] }, { advance: 2001, call: ['Wardrobe.tick'] }, { advance: 1000, call: ['Wardrobe.tick'] },
  { ents: ents({ me: { refObjId: 9003 } }), advance: 1500, call: ['Wardrobe.tick'] }, { ents: ents({ me: { refObjId: 12345 } }), call: ['Wardrobe.tick'] },
];

S['more catalogue rows'] = [
  ...LOAD, ...[1201, 1202, 1014].map(id => ({ call: ['WdData.classKey', { $row: id }] })), ...[1201, 1202].map(id => ({ call: ['WdData.formulaTf', { $row: id }] })),
  ...['COS_P_FOX', 'COS_P_WOLFY_01'].map(c => ({ call: ['WdData.nameOf', c] })),
];
S['outfit edge cases'] = [
  { cfg: { on: true, pet: 5 }, call: ['Wardrobe.cfg'] }, ...BODY,
  { call: ['Wardrobe.useOutfit', { pet: { atk: 70000, pick: 4294967296, mount: '12' } }] },
  { set: [['Wardrobe.view.slot', 'e0']], cfgSet: [['eq', { 0: { ref: 1007, hide: true } }]], call: ['Wardrobe.pick', { $row: 1007 }] },
  { cfgSet: [['pet', { atk: 8004, pick: 8007, mount: 0 }]], call: ['Wardrobe.onEntity', { $ent: 400 }] }, { call: ['Wardrobe.onEntity', { $ent: 401 }] },
  { cfgSet: [['realAnim', true]], call: ['Wardrobe.weaponTf', { $row: 2011 }, BOW] }, { call: ['Wardrobe.weaponTf', { $row: 2009 }, tf(13, 6)] },
  { gp: { localGid: LOCAL, inventory: [{ slot: 6, refObjId: 52, typeFlags: 236, plus: 1 }, { slot: 0, refObjId: 1001, typeFlags: HEAD }] }, cfgSet: [['eq', { 6: { plus: 7 }, 0: { ref: 1001 } }]], call: ['Wardrobe.eqPlan', { $inv: 1 }] },
  { gp: { localGid: LOCAL, inventory: [{ slot: 1, refObjId: 1102, typeFlags: tf(3, 10) }] }, set: [['Wardrobe.body', 'EU_W']], cfgSet: [['eq', { 0: { ref: 1101 }, 3: { ref: 1202 } }], ['phantom', true]], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { set: [['Wardrobe.body', 'EU_M']], call: ['Wardrobe.buildInv', { $inv: 1 }] },
  { set: [['Wardrobe.body', 'CH_M'], ['Wardrobe.setOpt', { deg: 5, cls: 'HEAVY', sox: 0, weapon: '', shield: false, plus: 0 }]], call: ['Wardrobe.applySet'] },
];
S['tick learns every two seconds'] = [
  ...LOAD, { call: ['Wardrobe.tick'] }, { advance: 2001, call: ['Wardrobe.tick'] },
  { gp: gp({ extra: [{ slot: 20, refObjId: 2012, typeFlags: tf(9, 6) + 4096 }] }), advance: 1500, call: ['Wardrobe.tick'] }, { advance: 600, call: ['Wardrobe.tick'] },
];
S['many random outfits'] = [
  ...BODY, ...Array.from({ length: 40 }, () => ({ call: ['Wardrobe.randomize'] })),
  { set: [['Wardrobe.body', 'EU_M']], label: 'european' }, ...Array.from({ length: 40 }, () => ({ call: ['Wardrobe.randomize'] })),
];

module.exports = { scenarios: S };
