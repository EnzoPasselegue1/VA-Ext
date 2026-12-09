// Achievement coins for the popup's "Succès" screen: a spinning 3D coin per achievement, with an
// emblem drawn after an iconic object of a well-known anime. Tiers get fancier as they go up:
//   bronze / argent: emblem engraved in the metal (monochrome relief)
//   or:              enamelled emblem in colour, shine and glow
//   platine:         + twinkling sparkles
//   légendaire:      + holographic face and orbiting particles
// The look lives in popup.css (.coin, .tier-*). A new, not yet revealed coin gets the class
// "mystery": a "?" face that wobbles until clicked (reveal animation in popup.js).

const TIERS = {
  bronze: "Bronze",
  silver: "Argent",
  gold: "Or",
  platinum: "Platine",
  legend: "Légendaire",
};

// Emblems, viewBox 0 0 100 100. Plain shapes, no ids (several copies live in the same page).
const EMBLEMS = (() => {
  const star = (cx, cy, r, inner = r * 0.45, n = 5) =>
    Array.from({ length: n * 2 }, (_, i) => {
      const a = (Math.PI / n) * i - Math.PI / 2;
      const d = i % 2 ? inner : r;
      return `${(cx + d * Math.cos(a)).toFixed(1)},${(cy + d * Math.sin(a)).toFixed(1)}`;
    }).join(" ");
  const fuzz = (cx, cy, r, spikes = 26) =>
    Array.from({ length: spikes * 2 }, (_, i) => {
      const a = (Math.PI / spikes) * i;
      const d = i % 2 ? r : r + 5 + (i % 4 === 1 ? 2 : 0);
      return `${(cx + d * Math.cos(a)).toFixed(1)},${(cy + d * Math.sin(a)).toFixed(1)}`;
    }).join(" ");
  const tomoe = (deg) =>
    `<g transform="rotate(${deg} 50 50)"><circle cx="50" cy="41" r="2.8" fill="#1a1a1a"/>` +
    `<path d="M52.6 40.2 Q55.5 43.5 53 47" stroke="#1a1a1a" stroke-width="1.8" fill="none" stroke-linecap="round"/></g>`;

  return {
    // One Piece: the straw hat
    "straw-hat": `
      <ellipse cx="50" cy="62" rx="40" ry="13" fill="#f2c94c" stroke="#a87b12" stroke-width="2.5"/>
      <path d="M26 61 Q22 76 50 76 Q78 76 74 61" fill="none" stroke="#d9ad3a" stroke-width="1.5" opacity=".8"/>
      <path d="M29 60 Q30 28 50 28 Q70 28 71 60 Z" fill="#f2c94c" stroke="#a87b12" stroke-width="2.5"/>
      <path d="M38 34 L41 52 M50 29 L50 52 M62 34 L59 52" stroke="#c99a26" stroke-width="1.6" opacity=".8"/>
      <path d="M29.5 50 Q50 57 70.5 50 L71 60 Q50 67 29 60 Z" fill="#d62828" stroke="#8b1010" stroke-width="1.5"/>`,

    // Onigiri, the anime snack
    onigiri: `
      <path d="M50 18 Q59 18 78 54 Q88 76 70 79 L30 79 Q12 76 22 54 Q41 18 50 18 Z" fill="#fbfbf7" stroke="#9aa0a6" stroke-width="2.5"/>
      <rect x="35" y="55" width="30" height="25" rx="3" fill="#1b4332" stroke="#0b2318" stroke-width="2"/>
      <path d="M38 60 h24 M38 66 h24" stroke="#2d6a4f" stroke-width="1.2" opacity=".7"/>
      <g fill="#c9cdd2"><ellipse cx="44" cy="35" rx="2" ry="1.2"/><ellipse cx="55" cy="42" rx="2" ry="1.2"/><ellipse cx="38" cy="48" rx="2" ry="1.2"/><ellipse cx="62" cy="50" rx="2" ry="1.2"/></g>
      <ellipse cx="45" cy="28" rx="5" ry="2.5" fill="#fff" opacity=".9" transform="rotate(-30 45 28)"/>`,

    // Ghibli: soot sprite holding a star candy
    soot: `
      <polygon points="${fuzz(50, 52, 24)}" fill="#141414"/>
      <circle cx="50" cy="52" r="24" fill="#1d1d1d"/>
      <circle cx="41" cy="47" r="8" fill="#fff"/><circle cx="59" cy="47" r="8" fill="#fff"/>
      <circle cx="42.5" cy="48" r="3.6" fill="#111"/><circle cx="57.5" cy="48" r="3.6" fill="#111"/>
      <polygon points="${star(76, 72, 9, 5, 8)}" fill="#ff8fab" stroke="#d63a6a" stroke-width="1.5"/>
      <path d="M70 66 L66 62 M73 80 L70 83" stroke="#141414" stroke-width="3" stroke-linecap="round"/>`,

    // Pokémon: the red and white capture ball
    ball: `
      <circle cx="50" cy="50" r="33" fill="#fafafa" stroke="#1f1f1f" stroke-width="4"/>
      <path d="M17 50 A33 33 0 0 1 83 50 Z" fill="#e63946" stroke="#1f1f1f" stroke-width="4" stroke-linejoin="round"/>
      <rect x="17" y="47" width="66" height="6" fill="#1f1f1f"/>
      <circle cx="50" cy="50" r="10" fill="#fafafa" stroke="#1f1f1f" stroke-width="4"/>
      <circle cx="50" cy="50" r="4.5" fill="#fff" stroke="#9ca3af" stroke-width="1.5"/>
      <path d="M29 35 Q35 25 47 22" stroke="#fff" stroke-width="3.5" opacity=".6" fill="none" stroke-linecap="round"/>`,

    // Demon Slayer: crossed swords, a black blade and a silver one, checkered guards
    katanas: `
      <g stroke-linecap="round">
        <line x1="24" y1="80" x2="82" y2="22" stroke="#222831" stroke-width="5.5"/>
        <line x1="25" y1="79" x2="80" y2="24" stroke="#4b5563" stroke-width="1.2"/>
        <line x1="76" y1="80" x2="18" y2="22" stroke="#dfe4ea" stroke-width="5.5"/>
        <line x1="75" y1="79" x2="20" y2="24" stroke="#ffffff" stroke-width="1.2"/>
        <line x1="14" y1="90" x2="27" y2="77" stroke="#7a1f1f" stroke-width="7"/>
        <line x1="86" y1="90" x2="73" y2="77" stroke="#1f3a7a" stroke-width="7"/>
      </g>
      <g transform="rotate(45 30 74)"><rect x="24" y="68" width="12" height="12" fill="#111"/><rect x="24" y="68" width="6" height="6" fill="#16a34a"/><rect x="30" y="74" width="6" height="6" fill="#16a34a"/></g>
      <g transform="rotate(-45 70 74)"><rect x="64" y="68" width="12" height="12" fill="#111"/><rect x="64" y="68" width="6" height="6" fill="#facc15"/><rect x="70" y="74" width="6" height="6" fill="#facc15"/></g>`,

    // Detective Conan: round glasses and red bow tie
    detective: `
      <circle cx="33" cy="40" r="14" fill="#bfe3ff" fill-opacity=".45" stroke="#1d1d1d" stroke-width="4"/>
      <circle cx="67" cy="40" r="14" fill="#bfe3ff" fill-opacity=".45" stroke="#1d1d1d" stroke-width="4"/>
      <path d="M47 39 Q50 34 53 39" stroke="#1d1d1d" stroke-width="4" fill="none"/>
      <path d="M26 34 L31 30 M60 34 L65 30" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M50 72 L30 61 L30 83 Z M50 72 L70 61 L70 83 Z" fill="#d62828" stroke="#7f1010" stroke-width="2" stroke-linejoin="round"/>
      <rect x="45" y="67" width="10" height="10" rx="3" fill="#a11717" stroke="#7f1010" stroke-width="1.5"/>`,

    // Naruto: the ninja headband
    headband: `
      <path d="M6 43 Q50 34 94 43 L94 61 Q50 52 6 61 Z" fill="#1e3a8a" stroke="#132559" stroke-width="2"/>
      <rect x="27" y="34" width="46" height="31" rx="4" fill="#d1d5db" stroke="#6b7280" stroke-width="2.5"/>
      <g fill="#6b7280"><circle cx="32" cy="39" r="1.8"/><circle cx="68" cy="39" r="1.8"/><circle cx="32" cy="60" r="1.8"/><circle cx="68" cy="60" r="1.8"/></g>
      <path d="M43 59 Q38 47 49 44 Q58 42 58 50 Q58 56 51 56 Q46 56 46.5 51.5 Q47 48.5 51 49" fill="none" stroke="#374151" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M55 44 L62 38 L58.5 46" fill="#374151"/>
      <path d="M43 59 L39 62" stroke="#374151" stroke-width="2.4" stroke-linecap="round"/>`,

    // Demon Slayer: the hanafuda sun earring
    hanafuda: `
      <path d="M50 8 V18" stroke="#9ca3af" stroke-width="3" stroke-linecap="round"/>
      <circle cx="50" cy="20" r="3.5" fill="none" stroke="#9ca3af" stroke-width="2"/>
      <rect x="30" y="23" width="40" height="64" rx="3" fill="#fbf6ea" stroke="#5b4636" stroke-width="2.5"/>
      <rect x="30" y="66" width="40" height="21" rx="2" fill="#7c2d12" opacity=".2"/>
      <circle cx="50" cy="52" r="10" fill="#dc2626"/>
      <g stroke="#dc2626" stroke-width="3" stroke-linecap="round">
        <path d="M50 30 V37 M50 67 V74 M30 52 H35 M65 52 H70 M36 38 L40 42 M64 38 L60 42 M36 66 L40 62 M64 66 L60 62"/>
      </g>`,

    // Naruto: the red eye with three tomoe
    eye: `
      <path d="M10 50 Q50 14 90 50 Q50 86 10 50 Z" fill="#fff" stroke="#1a1a1a" stroke-width="3.5" stroke-linejoin="round"/>
      <circle cx="50" cy="50" r="15" fill="#c1121f" stroke="#1a1a1a" stroke-width="2.5"/>
      <circle cx="50" cy="50" r="9" fill="none" stroke="#1a1a1a" stroke-width="1" opacity=".6"/>
      <circle cx="50" cy="50" r="4" fill="#1a1a1a"/>
      ${tomoe(0)}${tomoe(120)}${tomoe(240)}
      <circle cx="45" cy="44" r="2.5" fill="#fff" opacity=".8"/>`,

    // Attack on Titan: crossed wings, one white, one blue
    wings: `
      <g stroke-linejoin="round">
        <path d="M50 78 C52 54 62 32 86 22 C83 33 84 38 79 44 C78 50 73 52 71 57 C66 65 58 70 50 78 Z" fill="#f8fafc" stroke="#1e3a8a" stroke-width="2.5"/>
        <path d="M62 50 L79 44 M58 60 L71 57 M66 40 L83 32" stroke="#1e3a8a" stroke-width="1.5" opacity=".6"/>
        <g transform="translate(100 0) scale(-1 1)">
          <path d="M50 78 C52 54 62 32 86 22 C83 33 84 38 79 44 C78 50 73 52 71 57 C66 65 58 70 50 78 Z" fill="#1e40af" stroke="#0b1b4d" stroke-width="2.5"/>
          <path d="M62 50 L79 44 M58 60 L71 57 M66 40 L83 32" stroke="#93c5fd" stroke-width="1.5" opacity=".7"/>
        </g>
      </g>`,

    // One Piece: the pink top hat with the white cross
    "pink-hat": `
      <ellipse cx="50" cy="72" rx="36" ry="9" fill="#ec4899" stroke="#9d174d" stroke-width="2.5"/>
      <path d="M30 71 L30 30 Q50 20 70 30 L70 71 Q50 78 30 71 Z" fill="#f472b6" stroke="#9d174d" stroke-width="2.5"/>
      <path d="M30 62 Q50 69 70 62 L70 69 Q50 76 30 69 Z" fill="#be185d"/>
      <path d="M50 33 L50 55 M39 44 L61 44" stroke="#fff" stroke-width="7" stroke-linecap="square"/>
      <path d="M50 33 L50 55 M39 44 L61 44" stroke="#e5e7eb" stroke-width="2" stroke-linecap="square" opacity=".6"/>
      <path d="M35 31 Q37 50 35 66" stroke="#fff" stroke-width="2.5" opacity=".35" fill="none"/>`,

    // Dragon Ball: the flying golden cloud
    cloud: `
      <path d="M6 70 Q20 66 26 58 M4 58 Q16 56 22 50 M10 82 Q24 78 32 70" stroke="#fde68a" stroke-width="3" fill="none" stroke-linecap="round" opacity=".8"/>
      <path d="M28 72 Q16 72 18 61 Q20 52 31 54 Q31 40 46 40 Q56 30 68 38 Q82 36 84 50 Q95 54 90 65 Q87 74 74 72 Q66 80 52 76 Q40 82 28 72 Z" fill="#fcd34d" stroke="#b45309" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M38 52 Q44 46 52 50 M60 45 Q68 42 74 48" stroke="#fff7d6" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M40 68 Q50 72 60 68 M66 64 Q74 66 80 61" stroke="#d97706" stroke-width="2" fill="none" stroke-linecap="round" opacity=".7"/>`,

    // Death Note: the black notebook, a quill and an apple
    notebook: `
      <rect x="22" y="16" width="46" height="66" rx="3" fill="#121212" stroke="#4b4b4b" stroke-width="2"/>
      <rect x="22" y="16" width="7" height="66" fill="#262626"/>
      <path d="M35 34 h26 M37 41 h22" stroke="#e5e5e5" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M36 50 h24" stroke="#737373" stroke-width="1" opacity=".8"/>
      <path d="M86 10 Q66 26 60 52 L63 53 Q72 30 90 14 Z" fill="#f5f5f5" stroke="#9ca3af" stroke-width="1.5"/>
      <path d="M60 52 L58 60" stroke="#111" stroke-width="2" stroke-linecap="round"/>
      <circle cx="74" cy="75" r="12" fill="#c1121f" stroke="#7f0a14" stroke-width="2"/>
      <path d="M74 63 Q75 58 80 56" stroke="#5b3a1a" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      <path d="M76 61 Q84 56 86 62 Q80 64 76 61 Z" fill="#3f9142"/>
      <ellipse cx="69" cy="71" rx="3" ry="2" fill="#fff" opacity=".55" transform="rotate(-30 69 71)"/>`,

    // Sailor Moon: the crescent wand
    wand: `
      <rect x="46.5" y="52" width="7" height="38" rx="3.5" fill="#f9a8d4" stroke="#be185d" stroke-width="2"/>
      <path d="M46.5 62 h7 M46.5 72 h7 M46.5 82 h7" stroke="#be185d" stroke-width="1.5"/>
      <path d="M45.5 14.5 A20 20 0 1 0 69.5 38.5 A17 17 0 0 1 45.5 14.5 Z" fill="#fcd34d" stroke="#b45309" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="50" cy="52" r="6" fill="#e11d48" stroke="#fff" stroke-width="2"/>
      <polygon points="${star(76, 18, 7, 2.5, 4)}" fill="#fff"/>
      <polygon points="${star(24, 26, 5, 1.8, 4)}" fill="#fff" opacity=".85"/>`,

    // Dragon Ball: the four-star ball
    "dragon-ball": `
      <circle cx="50" cy="50" r="33" fill="#f97316" stroke="#9a3412" stroke-width="3"/>
      <circle cx="50" cy="50" r="27" fill="#fb923c" opacity=".55"/>
      <g fill="#dc2626" stroke="#7f1d1d" stroke-width="1">
        <polygon points="${star(50, 37, 7)}"/><polygon points="${star(37, 51, 7)}"/>
        <polygon points="${star(63, 51, 7)}"/><polygon points="${star(50, 64, 7)}"/>
      </g>
      <ellipse cx="38" cy="32" rx="10" ry="6" fill="#fff" opacity=".55" transform="rotate(-35 38 32)"/>
      <circle cx="64" cy="70" r="3" fill="#fff" opacity=".35"/>`,
  };
})();

// <div class="coin tier-x"> with a spinning front/edge/back. size in px.
function coinEl(ach, size = 76, delay = 0) {
  const coin = document.createElement("div");
  coin.className = `coin tier-${ach.tier}` + (ach.done ? "" : " locked");
  coin.style.setProperty("--s", size + "px");
  coin.style.setProperty("--d", delay + "s");
  const edges = Array.from({ length: 7 }, (_, i) => `<span class="coin-edge" style="--z:${i - 3}"></span>`).join("");
  const svg = (inner) => `<svg viewBox="0 0 100 100" aria-hidden="true">${inner}</svg>`;
  coin.innerHTML = `
    <div class="coin-glow"></div>
    <div class="coin-spin">
      ${edges}
      <div class="coin-face coin-front"><div class="coin-holo"></div><div class="coin-emblem">${svg(EMBLEMS[ach.emblem] || "")}</div><div class="coin-q">?</div></div>
      <div class="coin-face coin-back"><div class="coin-holo"></div><div class="coin-mono">VA<small>${TIERS[ach.tier]}</small></div></div>
    </div>
    ${ach.tier === "platinum" || ach.tier === "legend" ? '<i class="spark s1"></i><i class="spark s2"></i><i class="spark s3"></i>' : ""}
    ${ach.tier === "legend" ? '<div class="orbit"><i></i><i></i><i></i></div>' : ""}`;
  return coin;
}
