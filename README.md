# NIX

OpenSRO bot: hunting, potions, pet loot and automatic town trips. Developed by 100.

[![Ko-fi](https://img.shields.io/badge/Ko--fi-tip%20jar-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/nix100) Tip jar, no perks, no promises.

**[Install](https://raw.githubusercontent.com/nixxane/opensro-bot-lean/main/bot.lean.user.js)** with Violentmonkey or Tampermonkey (disable any other OpenSRO bot), then reload the game. It checks for updates itself.

**Safari (macOS):** Violentmonkey has no Safari version. Install the free [Userscripts](https://apps.apple.com/app/userscripts/id1463298887) app (or Tampermonkey for Safari), enable it under Safari > Settings > Extensions, then open the install link above. Safari support is untested: keep the game tab visible, because Safari throttles background tabs and the bot can stall. Needs Safari 15.4 or later. iPhone and iPad are not supported, since iOS suspends the page when you leave Safari.

## Start

1. **Combat:** save your hunting spot, pick attack skills, buffs, imbue.
2. **Loot:** choose what to collect. Summon your pickup pet and set it as collector.
3. **Supplies:** set HP/MP potion thresholds.
4. **F8** starts and stops.

The **Setup** page checks all this for you and fixes the next missing thing.

## Features

- Combat rotation, buffs with weapon swapping, Devil Spirit skills, imbue, party heal/buff, resurrection
- Pet and character looting with per-item rules (pick, store, sell, keep, drop)
- Optional pickup-pet slot balancing, and a primary/secondary weapon and shield that are never sold, stored or dropped
- Town trips by return scroll: potions, repair, warehouse, selling, reverse back
- Optional selling of ordinary gear from the character bag on town trips (off by default)
- Zero-setup leveling: picks hunting spots for your level and buys the next tier of NPC gear on town trips. Pick a character build (Glaive nuker, Blade tank, Bow nuker, Wizard and more) or leave it on Auto; skills that root the character, like Crystal Wall and Fire Wall, are never used
- Item alchemy, auto mastery and skills, stat points
- Auto trade: buy specialty goods in one town, walk to another and sell them (needs a trader suit and a transport)
- Automatic reconnect (optional auto-login after a server restart), optional start on entering the game, walk-back after death, anti-stuck, obstacle detours
- Minimap, session stats, wardrobe, share and import settings
- Discord session reports: post the current session totals to your own webhook every few minutes

Settings are saved per character.

## Keys

| Key | Action |
| --- | --- |
| **F8** | Start / stop |
| **F6** | Minimise to an icon / bring the panel back |
| **F7** | Fold panel (brings a minimised one back) |
| **Shift+F7** | Hide / show panel |
| **×** | Minimise to an icon, bot keeps running |

## More

- [Full manual](docs/manual.md)
- [Obstacle recovery](OBSTACLE-RECOVERY.md)
- [Live dashboard on your phone](live/README.md) (optional companion, runs on your own machine)
- Help, suggestions, bug reports: [Discord](https://discord.gg/C8TgkychSc), or **Settings → Send bug report** in the panel

## License

GPL-2.0-or-later, copyright nixxane. See [LICENSE](LICENSE).
