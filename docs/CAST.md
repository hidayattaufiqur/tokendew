# Farm cast

All art is original and drawn in code (`src/Tokendew/web/farm/creatures.js`), and the harness-to-creature mapping is the one small
table `CREATURE_OF` in that file.

| Harness | Creature | Character |
|---|---|---|
| claude | Toothless dino | Chubby, warm orange baby dino with a gummy smile. Helpers (subagents) are smaller hatchlings, some with a bit of eggshell on the head |
| hermes | Small panda | Round and small, one scarf colour per name |
| opencode | Tipsy whale | Small blue whale that floats just above the ground, rosy cheeks, a swaying path, hiccup bubbles |
| antigravity | Gigantic ant | Comically huge next to the others, glossy teal, six busy legs, carries oversized things |
| other | Chick | Plain little farm chick |

Rules for new art: every creature has its own walk, blink, idle, sleep, wait ("!"), error and work poses that suit its body. Colour
is never the only difference; each silhouette must be recognisable at a glance.
