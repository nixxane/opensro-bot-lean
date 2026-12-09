"""Build the bot-only userscript from reviewed core code and small lean modules."""
from pathlib import Path
import re
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from english_only import english_only, leftovers

base = Path(__file__).resolve().parent

# The core the bot's own modules build on, written clean-room from behaviour specs (cleanroom/README.md).
def core(name):
    return (base / name).read_text(encoding='utf-8').rstrip()
utils = core('core-util.js')
geometry = core('core-geometry.js')
hook = core('core-hook.js')
world = core('core-world.js')
display = core('core-display.js')
commands = core('core-commands.js')
ticker = core('core-ticker.js')
potion = core('core-potion.js')
combat = core('core-combat.js')
attackable = core('core-attackable.js')
hunt = core('core-hunt.js')
restock = core('core-restock.js')
walkback = (base / 'lean-walkback.js').read_text(encoding='utf-8')
icon_loader = core('core-icons.js')
# The window skin: 48 of the game's own interface textures, as data URLs (lean-skin-images.json). They are
# game art, kept as data.
skin = __import__('json').loads((base / 'lean-skin-images.json').read_text(encoding='utf-8'))
skin_keys = ['f_lu','f_mu','f_ru','f_ls','f_rs','f_ld','f_md','f_rd',
             'ib_lu','ib_mu','ib_ru','ib_ls','ib_rs','ib_ld','ib_md','ib_rd',
             'tile_a','btn','btn_f','btn_p','btn_d','tab_on','tab_off','stab_on','stab_off',
             'chk_on','chk_off','scr_bar','scr_btn','scr_btn_f','close','close_f',
             'bar','bar_l','bar_r','bars','bars_l','bars_r','tw_normal','tw_champion',
             'tw_giant','tw_party','tw_elite','tw_unique','ic_attack','ic_recovery','ic_sit','ic_autoget']
skin = 'const LEAN_SKIN = ' + __import__('json').dumps({k: skin[k] for k in skin_keys}, separators=(',', ':')) + ';'
skin += '\nconst LEAN_CSS = ' + __import__('json').dumps((base / 'lean-skin.css').read_text(encoding='utf-8')) + ';'
header = '''// ==UserScript==
// @name         nixxane bot
// @namespace    https://opensro.online/
// @version      1.2.308
// @updateURL    https://raw.githubusercontent.com/nixxane/opensro-bot-lean/main/bot.lean.meta.js
// @downloadURL  https://raw.githubusercontent.com/nixxane/opensro-bot-lean/main/bot.lean.user.js
// @description  Combat, reliable looting, potions, restocking and walk-back in one compact panel.
// @author       nixxane
// @license      GPL-2.0-or-later
// @match        https://opensro.online/play*
// @run-at       document-start
// @grant        none
// @sandbox      raw
// @inject-into  page
// @noframes
// ==/UserScript==

(function () {
'use strict';
const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
if (W.__SRO_ASISTAN__ || W.__SRO_LEAN__) {
  console.warn('[NIX] Another SRO assistant is active. Disable it and reload to use NIX.');
  return;
}
const VERSION = '1.2.308';
const APP = { version: VERSION };
Object.defineProperty(W, '__SRO_LEAN__', { value: APP });
Object.defineProperty(W, '__SRO_ASISTAN__', { value: APP });
const T = (tr, en) => en ?? tr;
'''
# Patch notes shown in the game after an update: notes/<version>.md, a "# title" line, "- " items, optional "> " note.
def release_notes():
    import re, json
    version = re.search(r"const VERSION = '([\d.]+)';", header).group(1)
    key = lambda v: tuple(int(x) for x in v.split('.'))
    releases = []
    for path in (base / 'notes').glob('*.md'):
        assert re.fullmatch(r'\d+\.\d+\.\d+', path.stem), 'notes file name is not a version: ' + path.name
        lines = [line.rstrip() for line in path.read_text(encoding='utf-8').splitlines() if line.strip()]
        assert lines and lines[0].startswith('# '), path.name + ' must start with "# title"'
        items = [line[2:] for line in lines[1:] if line.startswith('- ')]
        note = [line[2:] for line in lines[1:] if line.startswith('> ')]
        assert items and len(items) + len(note) == len(lines) - 1, path.name + ': every line after the title starts with "- " or "> "'
        releases.append({'version': path.stem, 'title': lines[0][2:], 'items': items, **({'note': ' '.join(note)} if note else {})})
    releases.sort(key=lambda r: key(r['version']), reverse=True)
    assert releases and releases[0]['version'] == version, 'write notes/' + version + '.md before building'
    return 'const RELEASE_NOTES = ' + json.dumps(releases[:8], ensure_ascii=False) + ';'
parts = [header, utils, (base / 'lean-settings.js').read_text(encoding='utf-8'), geometry,
         hook, display, world, commands, ticker, potion, attackable, combat, restock, hunt,
         (base / 'lean-clipper.js').read_text(encoding='utf-8'),
         (base / 'lean-clip-route.js').read_text(encoding='utf-8'),
         (base / 'lean-navigation.js').read_text(encoding='utf-8'),
         (base / 'lean-pursuit-navigation.js').read_text(encoding='utf-8'),
         (base / 'lean-navdata-index.js').read_text(encoding='utf-8'),
         (base / 'lean-route.js').read_text(encoding='utf-8'),
         (base / 'lean-route-check.js').read_text(encoding='utf-8'), walkback,
         (base / 'lean-loot.js').read_text(encoding='utf-8'),
         (base / 'lean-stats.js').read_text(encoding='utf-8'),
         (base / 'lean-party.js').read_text(encoding='utf-8'),
         (base / 'lean-resurrect.js').read_text(encoding='utf-8'),
         (base / 'lean-speed-scroll.js').read_text(encoding='utf-8'),
         (base / 'lean-repair-hammer.js').read_text(encoding='utf-8'),
         (base / 'lean-scrolls.js').read_text(encoding='utf-8'),
         (base / 'lean-towns-data.js').read_text(encoding='utf-8'),
         (base / 'lean-town.js').read_text(encoding='utf-8'),
         (base / 'lean-quest-data.js').read_text(encoding='utf-8'),
         (base / 'lean-quest.js').read_text(encoding='utf-8'),
         (base / 'lean-stall.js').read_text(encoding='utf-8'),
         (base / 'lean-sell-star.js').read_text(encoding='utf-8'),
         (base / 'lean-travel-data.js').read_text(encoding='utf-8'),
         (base / 'lean-travel.js').read_text(encoding='utf-8'),
         (base / 'lean-buff-gear.js').read_text(encoding='utf-8'),
         (base / 'lean-support.js').read_text(encoding='utf-8'),
         (base / 'lean-trade.js').read_text(encoding='utf-8'),
         (base / 'lean-lure.js').read_text(encoding='utf-8'),
         (base / 'lean-search.js').read_text(encoding='utf-8'),
         (base / 'lean-controller.js').read_text(encoding='utf-8'),
         (base / 'lean-pet.js').read_text(encoding='utf-8'),
         (base / 'lean-mall.js').read_text(encoding='utf-8'),
         (base / 'lean-leveling-data.js').read_text(encoding='utf-8'),
         (base / 'lean-builds-data.js').read_text(encoding='utf-8'),
         (base / 'lean-leveling.js').read_text(encoding='utf-8'),
         (base / 'lean-levelspot.js').read_text(encoding='utf-8'),
         (base / 'lean-antistuck.js').read_text(encoding='utf-8'),
         (base / 'lean-chase.js').read_text(encoding='utf-8'),
         (base / 'lean-trap.js').read_text(encoding='utf-8'),
         (base / 'lean-reconnect.js').read_text(encoding='utf-8'),
         (base / 'lean-autostart.js').read_text(encoding='utf-8'),
         (base / 'lean-mastery.js').read_text(encoding='utf-8'),
         (base / 'lean-statpoints.js').read_text(encoding='utf-8'),
         (base / 'lean-trace.js').read_text(encoding='utf-8'),
         (base / 'lean-share.js').read_text(encoding='utf-8'),
         (base / 'lean-setup.js').read_text(encoding='utf-8'),
         (base / 'lean-pet-potion.js').read_text(encoding='utf-8'),
         skin, icon_loader, (base / 'lean-icons.js').read_text(encoding='utf-8'),
         (base / 'lean-skills.js').read_text(encoding='utf-8'),
         (base / 'lean-spirit.js').read_text(encoding='utf-8'),
         core('core-wardrobe.js'),
         (base / 'lean-wardrobe.js').read_text(encoding='utf-8'),
         (base / 'lean-alchemy-data.js').read_text(encoding='utf-8'),
         (base / 'lean-alchemy.js').read_text(encoding='utf-8'),
         (base / 'lean-alchemy-buy.js').read_text(encoding='utf-8'),
         release_notes(), (base / 'lean-update.js').read_text(encoding='utf-8'),
         (base / 'lean-diagnostics.js').read_text(encoding='utf-8'),
         (base / 'lean-reports.js').read_text(encoding='utf-8'),
         (base / 'lean-reporter.js').read_text(encoding='utf-8'),
         (base / 'lean-nearby.js').read_text(encoding='utf-8'),
         (base / 'lean-live.js').read_text(encoding='utf-8'),
         (base / 'lean-items.js').read_text(encoding='utf-8'),
         (base / 'lean-equip.js').read_text(encoding='utf-8'),
         (base / 'lean-map.js').read_text(encoding='utf-8'),
         (base / 'lean-render.js').read_text(encoding='utf-8'),
         (base / 'lean-ui.js').read_text(encoding='utf-8'),
         (base / 'lean-session.js').read_text(encoding='utf-8'),
         (base / 'lean-logging.js').read_text(encoding='utf-8'),
         (base / 'lean-log-messages.js').read_text(encoding='utf-8'),
         (base / 'lean-refusals.js').read_text(encoding='utf-8'),
         (base / 'lean-log-ui.js').read_text(encoding='utf-8'),
         (base / 'lean-boot.js').read_text(encoding='utf-8'), '})();\n']
output = '\n\n'.join(parts).replace('[SRO Asistan]', '[NIX]')
output = english_only(output)
left = leftovers(output)
assert not left, 'Turkish text left in the bot: ' + repr(left[:5])
(base / 'bot.lean.user.js').write_text(output, encoding='utf-8', newline='\n')
(base / 'bot.lean.meta.js').write_text(header[:header.index('// ==/UserScript==') + len('// ==/UserScript==')] + '\n', encoding='utf-8', newline='\n')
print(f'Built bot.lean.user.js: {len(output.encode("utf-8")):,} bytes, {len(output.splitlines()):,} lines')
