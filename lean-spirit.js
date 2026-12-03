// Devil's Spirit: a worn, awake Spirit lends its wearer up to four skills it can cast without learning them
// (the game sends them as gameplay.spiritSkills; they change with the Spirit's plus and empty when it lapses).
// They count as castable, and with "Keep Devil Spirit skills up" on, each self-castable one is kept up like a
// hunting buff: cast when it is missing and off cooldown, never while walking back.
const Spirit = {
  cfg() { return Settings.profile.macro; },
  ids() { const list = World.gp?.spiritSkills; return Array.isArray(list) ? list.filter(id => Number.isInteger(id) && id > 0) : []; },
  has(id) { return this.ids().includes(id); },
  // The lent skills the buff loop can cast on the character itself (no metadata: the cast cannot be aimed).
  usable() {
    return this.ids().map(id => World.skill(id)).filter(s => s && s.active !== false && !s.groundTarget && !(s.targetRequired && !(s.targets & 1) && !s.targetSelf));
  },
  entries() {
    const taken = new Set((this.cfg().buffs || []).map(b => b && (b.group ?? b.id)));
    return this.usable().filter(s => !taken.has(s.group ?? s.id)).map(s => ({ id: s.id, group: s.group ?? s.id, enabled: true, mode: 'hunt', refreshS: 3, spirit: true }));
  },
  status() {
    const ids = this.ids();
    if (!ids.length) return 'No Devil Spirit skills now: wear a Devil Spirit that has not expired.';
    return 'Your Devil Spirit lends: ' + ids.map(id => World.skillName(id) + (World.buffRemaining(id) > 0 ? ' (up)' : '')).join(', ') + '.';
  },
  draw(parent) {
    const box = UI.group('Devil Spirit');
    box.append(UI.check('Keep Devil Spirit skills up while hunting', () => this.cfg().spirit, v => { this.cfg().spirit = v; }));
    this.note = el('p', this.status(), 'muted');
    box.append(this.note, el('p', 'Casts the skills your worn Devil Spirit gives (they change with its plus) whenever they are off and ready. Skills you already put in the buff list below follow that list instead.', 'muted'));
    parent.append(box);
  },
};
{
  const learned = World.learned;
  World.learned = function (id) { return learned.call(this, id) || Spirit.has(id); };
  const buffs = Combat.buffs;
  Combat.buffs = function (hunting) {
    const M = Settings.profile.macro;
    if (!hunting || !M.spirit) return buffs.call(this, hunting);
    const extra = Spirit.entries();
    if (!extra.length) return buffs.call(this, hunting);
    const original = M.buffs;
    M.buffs = [...(original || []), ...extra];
    try { return buffs.call(this, hunting); } finally { M.buffs = original; }
  };
}
