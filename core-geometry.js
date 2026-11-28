// core-helpers: clean-room implementation (see cleanroom/spec/helpers.md)

// ---- world coordinates ----
// A region is a 1920 x 1920 square. Outside dungeons the regionId holds the X index in its
// low 8 bits and the Z index above them; bit 0x8000 marks a dungeon.
const SECTOR = 1920;
const DUNGEON = 0x8000;

function regionDelta(a, b) {
  const ra = a.regionId;
  const rb = b.regionId;
  if ((ra & DUNGEON) || (rb & DUNGEON)) {
    if (ra !== rb) return null;
    return [b.x - a.x, b.z - a.z];
  }
  const dxRegions = (rb & 255) - (ra & 255);
  const dzRegions = (rb >>> 8) - (ra >>> 8);
  return [b.x - a.x + dxRegions * SECTOR, b.z - a.z + dzRegions * SECTOR];
}

function dist2D(a, b) {
  if (!a || !b) return Infinity;
  const d = regionDelta(a, b);
  if (!d) return Infinity;
  return Math.hypot(d[0], d[1]);
}

// The X/Y the minimap shows.
function displayCoords(p) {
  if (!p) return null;
  const localX = Math.trunc(p.x / 10);
  const localY = Math.trunc(p.z / 10);
  if (p.regionId & DUNGEON) return { x: localX, y: localY, dungeon: true };
  const rx = p.regionId & 255;
  const rz = p.regionId >>> 8;
  return { x: (rx - 135) * 192 + localX, y: (rz - 92) * 192 + localY };
}

// ---- monster grade ----
const RARITY = { 0: 'normal', 1: 'champion', 3: 'unique', 4: 'giant', 5: 'titan', 6: 'elite' };
const RARITY_HP = { normal: 1, champion: 2, unique: 1, giant: 20, titan: 100, elite: 4 };

function monsterClass(e) {
  if (!e) return 'normal';
  if (e.rarityAuxIcon === 1) return 'party'; // aux icon 1 = party monster
  const key = e.rarity ?? 0;
  return Object.prototype.hasOwnProperty.call(RARITY, key) ? RARITY[key] : 'normal';
}

function rotationKey(cls) {
  return cls === 'titan' ? 'unique' : cls;
}

function effectiveMaxHp(e) {
  if (!e || typeof e.maxHp !== 'number' || !Number.isFinite(e.maxHp)) return undefined;
  const key = e.rarity ?? 0;
  const grade = Object.prototype.hasOwnProperty.call(RARITY, key) ? RARITY[key] : 'normal';
  const partyFactor = e.rarityAuxIcon === 1 ? 10 : 1;
  return e.maxHp * RARITY_HP[grade] * partyFactor;
}

// ---- item type words ----
// typeFlags packs the type IDs: bit 1 is a flag, TID1 = bits 2-4, TID2 = bits 5-6,
// TID3 = bits 7-10, TID4 = bits 11 and up.
const ItemType = (() => {
  const tid1 = (tf) => (tf >> 2) & 7;
  const tid2 = (tf) => (tf >> 5) & 3;
  const tid3 = (tf) => (tf >> 7) & 15;
  const tid4 = (tf) => tf >>> 11;
  const flagClear = (tf) => (tf & 2) === 0;
  const isConsumable = (tf) => tid1(tf) === 3 && tid2(tf) === 3;

  const api = {
    isPotion(tf) {
      return flagClear(tf) && isConsumable(tf) && tid3(tf) === 1;
    },
    // 1 HP, 2 MP, 3 vigor; 4, 5, 7, 9 companion potions
    potionCategory(tf) {
      return api.isPotion(tf) ? tid4(tf) : 0;
    },
    isCure(tf) {
      return flagClear(tf) && isConsumable(tf) && tid3(tf) === 2 && tid4(tf) !== 7;
    },
    useTarget(tf) {
      if (!isConsumable(tf)) return '';
      const t3 = tid3(tf);
      const t4 = (tf >>> 11) & 31;
      if (t3 === 1 && t4 === 6) return 'revival';
      if (t3 === 13 && t4 === 12) return 'summoner';
      if (t3 === 1 && (t4 === 4 || t4 === 5 || t4 === 7 || t4 === 9)) return 'companion';
      if (t3 === 2 && t4 === 7) return 'companion';
      return '';
    },
    isReturnScroll(tf) {
      if (!(flagClear(tf) && isConsumable(tf) && tid3(tf) === 3)) return false;
      const t4 = tid4(tf);
      return t4 === 1 || t4 === 3;
    },
    isGold(tf) {
      return tid2(tf) === 3 && tid3(tf) === 5;
    },
    isEquipment(tf) {
      return flagClear(tf) && tid1(tf) === 3 && tid2(tf) === 1;
    },
    isStackable(tf) {
      return flagClear(tf) && isConsumable(tf);
    },
  };
  return api;
})();

// ---- status effects (bit number -> name) ----
const ABNORMAL_NAMES = {
  0: 'Freeze', 1: 'Frostbite', 2: 'Shock', 3: 'Burn', 4: 'Poison', 5: 'Zombie',
  6: 'Sleep', 7: 'Bind', 8: 'Slow', 9: 'Fear', 10: 'Dull', 11: 'Bleed',
  13: 'Darkness', 14: 'Stun', 15: 'Disease', 16: 'Confusion', 17: 'Decay', 18: 'Weaken',
  19: 'Impotent', 20: 'Division', 21: 'Panic', 22: 'Combustion', 24: 'Hidden',
};

// All 32 bits except Zombie (bit 5), which auto-potion does not cure.
const CURABLE_MASK = (~(1 << 5)) >>> 0;
