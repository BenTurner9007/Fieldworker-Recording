// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Munsell soil colour picker for the context sheet (optional, alongside the
// free-text Colour). Tap the chip you matched on the physical chart; the box
// gets the code, e.g. "10YR 4/3 (moist)". The box can always be typed in.
//
// Screen colours are APPROXIMATE: computed from the public Munsell renotation
// data (illuminant C → sRGB). Phones and daylight vary, so they're a check
// against typos, never a replacement for the chart. Codes only, no colour names.
// The same table is in supabase/munsell.sql (fw_munsell_hex) for QGIS.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Approximate screen colour of each chip, keyed by its code. */
export const MUNSELL = {"10R 2/1":"#3a2e2d","10R 2/2":"#412b29","10R 2/3":"#472925","10R 2/4":"#4d2521","10R 2/6":"#571e1a","10R 2/8":"#611212","10R 2.5/1":"#463937","10R 2.5/2":"#4e3633","10R 2.5/3":"#55332e","10R 2.5/4":"#5b302a","10R 2.5/6":"#662921","10R 2.5/8":"#701e18","10R 3/1":"#524542","10R 3/2":"#5a423d","10R 3/3":"#613f38","10R 3/4":"#683c33","10R 3/6":"#733529","10R 3/8":"#7e2c1e","10R 4/1":"#6a5d5b","10R 4/2":"#735b55","10R 4/3":"#7b584f","10R 4/4":"#82554a","10R 4/6":"#8e4f3e","10R 4/8":"#9a4832","10R 5/1":"#837774","10R 5/2":"#8b756f","10R 5/3":"#947269","10R 5/4":"#9b6f62","10R 5/6":"#a96955","10R 5/8":"#b66248","10R 6/1":"#9d918e","10R 6/2":"#a58e88","10R 6/3":"#ae8c82","10R 6/4":"#b6897b","10R 6/6":"#c4846f","10R 6/8":"#d17d62","10R 7/1":"#b6aba8","10R 7/2":"#bfa9a2","10R 7/3":"#c8a69c","10R 7/4":"#d0a395","10R 7/6":"#e09e88","10R 7/8":"#ef9779","10R 8/1":"#d0c6c3","10R 8/2":"#d7c4be","10R 8/3":"#e2c1b6","10R 8/4":"#ecbeae","10R 8/6":"#fdb8a0","2.5YR 2/1":"#392e2c","2.5YR 2/2":"#402c27","2.5YR 2/3":"#472922","2.5YR 2/4":"#4c261d","2.5YR 2/6":"#562011","2.5YR 2/8":"#5f1700","2.5YR 2.5/1":"#453936","2.5YR 2.5/2":"#4d3730","2.5YR 2.5/3":"#54342b","2.5YR 2.5/4":"#5a3125","2.5YR 2.5/6":"#642b18","2.5YR 2.5/8":"#6d2305","2.5YR 3/1":"#514541","2.5YR 3/2":"#59423b","2.5YR 3/3":"#604035","2.5YR 3/4":"#663d2e","2.5YR 3/6":"#713820","2.5YR 3/8":"#79320f","2.5YR 4/1":"#6a5d59","2.5YR 4/2":"#725b52","2.5YR 4/3":"#7a584b","2.5YR 4/4":"#815644","2.5YR 4/6":"#8c5136","2.5YR 4/8":"#964b26","2.5YR 5/1":"#837773","2.5YR 5/2":"#8b756c","2.5YR 5/3":"#937265","2.5YR 5/4":"#9a705e","2.5YR 5/6":"#a76b4e","2.5YR 5/8":"#b3653d","2.5YR 6/1":"#9d918c","2.5YR 6/2":"#a68f85","2.5YR 6/3":"#ae8c7e","2.5YR 6/4":"#b58a76","2.5YR 6/6":"#c38567","2.5YR 6/8":"#cf8057","2.5YR 7/1":"#b7aba6","2.5YR 7/2":"#bfa99f","2.5YR 7/3":"#c8a798","2.5YR 7/4":"#d0a490","2.5YR 7/6":"#df9f7f","2.5YR 7/8":"#ec9a6f","2.5YR 8/1":"#d0c6c1","2.5YR 8/2":"#d8c4bb","2.5YR 8/3":"#e2c1b1","2.5YR 8/4":"#ecbea8","2.5YR 8/6":"#fbb998","5YR 2/1":"#392f2b","5YR 2/2":"#3f2d25","5YR 2/3":"#452a1e","5YR 2/4":"#4a2817","5YR 2/6":"#522303","5YR 2.5/1":"#453a35","5YR 2.5/2":"#4c372e","5YR 2.5/3":"#523527","5YR 2.5/4":"#573320","5YR 2.5/6":"#602e0c","5YR 3/1":"#514540","5YR 3/2":"#584338","5YR 3/3":"#5e4132","5YR 3/4":"#633f2a","5YR 3/6":"#6d3b19","5YR 3/8":"#743700","5YR 4/1":"#6a5e58","5YR 4/2":"#715c4f","5YR 4/3":"#795947","5YR 4/4":"#7f573f","5YR 4/6":"#88532f","5YR 4/8":"#904f1b","5YR 5/1":"#837771","5YR 5/2":"#8a7569","5YR 5/3":"#927361","5YR 5/4":"#987158","5YR 5/6":"#a46d46","5YR 5/8":"#ae6931","5YR 6/1":"#9d918b","5YR 6/2":"#a58f82","5YR 6/3":"#ac8d7a","5YR 6/4":"#b38b71","5YR 6/6":"#c0875e","5YR 6/8":"#ca834b","5YR 7/1":"#b7aba5","5YR 7/2":"#bfa99c","5YR 7/3":"#c7a793","5YR 7/4":"#cea58a","5YR 7/6":"#dba177","5YR 7/8":"#e69d64","5YR 8/1":"#d1c6bf","5YR 8/2":"#d9c4b6","5YR 8/3":"#e1c2ac","5YR 8/4":"#e9c0a2","5YR 8/6":"#f7bc90","7.5YR 2/1":"#382f2a","7.5YR 2/2":"#3e2d23","7.5YR 2/3":"#432c1b","7.5YR 2/4":"#472a12","7.5YR 2.5/1":"#443a34","7.5YR 2.5/2":"#4a382c","7.5YR 2.5/3":"#503724","7.5YR 2.5/4":"#54351b","7.5YR 2.5/6":"#5c3100","7.5YR 3/1":"#50463f","7.5YR 3/2":"#574437","7.5YR 3/3":"#5c422f","7.5YR 3/4":"#604126","7.5YR 3/6":"#683e11","7.5YR 4/1":"#695e57","7.5YR 4/2":"#705c4d","7.5YR 4/3":"#775a44","7.5YR 4/4":"#7c593a","7.5YR 4/6":"#845628","7.5YR 4/8":"#8b530f","7.5YR 5/1":"#827870","7.5YR 5/2":"#897667","7.5YR 5/3":"#90745e","7.5YR 5/4":"#967354","7.5YR 5/6":"#a16f3f","7.5YR 5/8":"#a96c27","7.5YR 6/1":"#9c928a","7.5YR 6/2":"#a49080","7.5YR 6/3":"#aa8e76","7.5YR 6/4":"#b18d6d","7.5YR 6/6":"#bc8958","7.5YR 6/8":"#c58641","7.5YR 7/1":"#b6aca3","7.5YR 7/2":"#beaa99","7.5YR 7/3":"#c5a88f","7.5YR 7/4":"#cba785","7.5YR 7/6":"#d7a470","7.5YR 7/8":"#e1a15a","7.5YR 8/1":"#d0c6bd","7.5YR 8/2":"#d8c5b3","7.5YR 8/3":"#dfc3a8","7.5YR 8/4":"#e6c29e","7.5YR 8/6":"#f3be89","7.5YR 8/8":"#febb71","10YR 2/1":"#373029","10YR 2/2":"#3c2e21","10YR 2/3":"#402d18","10YR 2/4":"#442c0d","10YR 2.5/1":"#433a33","10YR 2.5/2":"#48392a","10YR 2.5/3":"#4d3821","10YR 2.5/4":"#513716","10YR 3/1":"#4f463e","10YR 3/2":"#544535","10YR 3/3":"#59442c","10YR 3/4":"#5d4322","10YR 3/6":"#634008","10YR 4/1":"#685f56","10YR 4/2":"#6e5d4b","10YR 4/3":"#735c41","10YR 4/4":"#785b36","10YR 4/6":"#7f5921","10YR 4/8":"#845700","10YR 5/1":"#81786f","10YR 5/2":"#877764","10YR 5/3":"#8d765a","10YR 5/4":"#92744f","10YR 5/6":"#9b7237","10YR 5/8":"#a2701b","10YR 6/1":"#9b9288","10YR 6/2":"#a1917d","10YR 6/3":"#a79072","10YR 6/4":"#ac8f67","10YR 6/6":"#b68c50","10YR 6/8":"#be8a36","10YR 7/1":"#b5aca2","10YR 7/2":"#bcab96","10YR 7/3":"#c2aa8b","10YR 7/4":"#c7a97f","10YR 7/6":"#d1a768","10YR 7/8":"#d9a450","10YR 8/1":"#cfc7bc","10YR 8/2":"#d6c6af","10YR 8/3":"#dcc5a4","10YR 8/4":"#e2c498","10YR 8/6":"#ecc181","10YR 8/8":"#f5bf68","2.5Y 2/1":"#363028","2.5Y 2/2":"#3a2f20","2.5Y 2/3":"#3d2e16","2.5Y 2/4":"#402e07","2.5Y 2.5/1":"#413b33","2.5Y 2.5/2":"#453a29","2.5Y 2.5/3":"#49391f","2.5Y 2.5/4":"#4d3912","2.5Y 3/1":"#4d473e","2.5Y 3/2":"#514634","2.5Y 3/3":"#55452a","2.5Y 3/4":"#59451f","2.5Y 3/6":"#5e4301","2.5Y 4/1":"#665f55","2.5Y 4/2":"#6b5f49","2.5Y 4/3":"#705e3f","2.5Y 4/4":"#735d33","2.5Y 4/6":"#795c1b","2.5Y 5/1":"#80796e","2.5Y 5/2":"#857862","2.5Y 5/3":"#8a7757","2.5Y 5/4":"#8e774b","2.5Y 5/6":"#957530","2.5Y 5/8":"#9a740f","2.5Y 6/1":"#999387","2.5Y 6/2":"#9e927a","2.5Y 6/3":"#a3916f","2.5Y 6/4":"#a89163","2.5Y 6/6":"#b08f4a","2.5Y 6/8":"#b68e2d","2.5Y 7/1":"#b3ada0","2.5Y 7/2":"#b9ac93","2.5Y 7/3":"#beac88","2.5Y 7/4":"#c3ab7c","2.5Y 7/6":"#cba963","2.5Y 7/8":"#d1a848","2.5Y 8/1":"#cec7ba","2.5Y 8/2":"#d3c7ac","2.5Y 8/3":"#d8c6a0","2.5Y 8/4":"#ddc694","2.5Y 8/6":"#e5c47b","2.5Y 8/8":"#edc361","5Y 2/1":"#343028","5Y 2/2":"#37301f","5Y 2/3":"#3a3014","5Y 2/4":"#3d2f04","5Y 2.5/1":"#403c32","5Y 2.5/2":"#433b29","5Y 2.5/3":"#463b1e","5Y 2.5/4":"#493a0f","5Y 3/1":"#4b473e","5Y 3/2":"#4f4733","5Y 3/3":"#524729","5Y 3/4":"#54461e","5Y 3/6":"#594500","5Y 4/1":"#646054","5Y 4/2":"#686049","5Y 4/3":"#6c5f3d","5Y 4/4":"#6f5f30","5Y 4/6":"#735e15","5Y 5/1":"#7e796d","5Y 5/2":"#817961","5Y 5/3":"#857955","5Y 5/4":"#887948","5Y 5/6":"#8e782c","5Y 5/8":"#927702","5Y 6/1":"#989386","5Y 6/2":"#9b9379","5Y 6/3":"#9f936d","5Y 6/4":"#a29361","5Y 6/6":"#a89245","5Y 6/8":"#ad9124","5Y 7/1":"#b2ada0","5Y 7/2":"#b6ad92","5Y 7/3":"#b9ad85","5Y 7/4":"#bcad78","5Y 7/6":"#c2ad5e","5Y 7/8":"#c7ac41","5Y 8/1":"#ccc8b9","5Y 8/2":"#d0c8ab","5Y 8/3":"#d3c89e","5Y 8/4":"#d6c891","5Y 8/6":"#dcc876","5Y 8/8":"#e2c759","N 2.5/":"#3c3c3c","10Y 2.5/1":"#3d3c33","5GY 2.5/1":"#3a3d35","10GY 2.5/1":"#373e38","5G 2.5/1":"#363e3a","10G 2.5/1":"#353e3b","5BG 2.5/1":"#343e3d","10BG 2.5/1":"#343e3f","5B 2.5/1":"#343d41","10B 2.5/1":"#363d42","5PB 2.5/1":"#393c43","N 3/":"#474848","10Y 3/1":"#49483e","5GY 3/1":"#464940","10GY 3/1":"#424943","5G 3/1":"#414a45","10G 3/1":"#404a47","5BG 3/1":"#3f4a49","10BG 3/1":"#3f4a4b","5B 3/1":"#3f494d","10B 3/1":"#41494e","5PB 3/1":"#44484f","N 4/":"#606060","10Y 4/1":"#616155","5GY 4/1":"#5e6257","10GY 4/1":"#5a625a","5G 4/1":"#58635d","10G 4/1":"#57635f","5BG 4/1":"#576261","10BG 4/1":"#576263","5B 4/1":"#586265","10B 4/1":"#5a6166","5PB 4/1":"#5d6067","N 5/":"#797979","10Y 5/1":"#7b7a6e","5GY 5/1":"#777b6f","10GY 5/1":"#737c73","5G 5/1":"#717c76","10G 5/1":"#707c78","5BG 5/1":"#6f7c7b","10BG 5/1":"#707c7d","5B 5/1":"#717b7e","10B 5/1":"#737b80","5PB 5/1":"#767a80","N 6/":"#939393","10Y 6/1":"#959486","5GY 6/1":"#919588","10GY 6/1":"#8c968c","5G 6/1":"#8a968f","10G 6/1":"#899692","5BG 6/1":"#899694","10BG 6/1":"#899697","5B 6/1":"#8b9598","10B 6/1":"#8d9499","5PB 6/1":"#909499","N 7/":"#adadad","10Y 7/1":"#afaea0","5GY 7/1":"#acafa1","10GY 7/1":"#a6b0a5","5G 7/1":"#a3b1a9","10G 7/1":"#a2b1ac","5BG 7/1":"#a2b1ae","10BG 7/1":"#a3b0b0","5B 7/1":"#a5afb2","10B 7/1":"#a7afb3","5PB 7/1":"#aaaeb3","N 8/":"#c8c8c8","10Y 8/1":"#cac9b9","5GY 8/1":"#c6caba","10GY 8/1":"#c0cbbf","5G 8/1":"#bdcbc3","10G 8/1":"#bccbc6","5BG 8/1":"#bccbc8","10BG 8/1":"#bdcbcb","5B 8/1":"#bfcacc","10B 8/1":"#c2c9cd","5PB 8/1":"#c5c8cd"};

// Chart pages: soil hues (value down, chroma across) and the two gley pages (value down, hue across).
const SOIL = ['10R', '2.5YR', '5YR', '7.5YR', '10YR', '2.5Y', '5Y'];
const GLEY = { 'Gley 1': ['N', '10Y', '5GY', '10GY', '5G'], 'Gley 2': ['10G', '5BG', '10BG', '5B', '10B', '5PB'] };
const VALUES = [8, 7, 6, 5, 4, 3, 2.5, 2];
const CHROMAS = [1, 2, 3, 4, 6, 8];
const key = (h, v, c) => (h === 'N' ? `N ${v}/` : `${h} ${v}/${c}`);

/** Read a typed code ("10yr4/3", "10YR 4/3 (dry)", "N 5/") → { hue, value, chroma, key, moist }. */
export function parseMunsell(text) {
  const m = String(text || '').match(/^\s*(N|\d+(?:\.\d+)?\s*(?:YR|Y|R|GY|G|BG|B|PB))\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)?/i);
  if (!m) return null;
  const hue = m[1].replace(/\s+/g, '').toUpperCase(), value = Number(m[2]), chroma = hue === 'N' ? 0 : Number(m[3] || 0);
  return { hue, value, chroma, key: key(hue, value, chroma), moist: !/\bdry\b/i.test(text) };
}
export const munsellHex = (text) => MUNSELL[parseMunsell(text)?.key] || null;

const pageOf = (hue) => (SOIL.includes(hue) ? hue : Object.keys(GLEY).find((g) => GLEY[g].includes(hue)) || '10YR');

function setValue(el, v) {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Add the chart picker under the Munsell boxes on a context form. */
export function attachMunsell(form) {
  for (const el of form.querySelectorAll('[name="munsell"], [name="munsell2"]')) {
    const wrap = el.closest('.field');
    if (!wrap) continue;
    const st = { page: pageOf(parseMunsell(el.value)?.hue), moist: parseMunsell(el.value)?.moist ?? true };
    let picking = false; // true while the picker itself is changing the box
    const det = document.createElement('details');
    det.className = 'builder munsell';
    det.innerHTML = '<summary>Pick from the chart</summary><div class="builder-body"></div>';
    wrap.append(det);
    const body = det.querySelector('.builder-body');
    const chipBtn = (k, label, cur) => MUNSELL[k]
      ? `<button type="button" class="mun-chip" data-k="${esc(k)}" style="--c:${MUNSELL[k]}" aria-pressed="${k === cur}" title="${esc(k)}"><span>${esc(label)}</span></button>`
      : '<span class="mun-none"></span>';
    const draw = () => {
      const p = parseMunsell(el.value), cur = p?.key;
      const gley = GLEY[st.page];
      const cols = gley || CHROMAS;
      const grid = `<div class="mun-grid" style="--cols:${cols.length}"><span></span>${cols.map((c) => `<b>${gley ? esc(c) : '/' + c}</b>`).join('')}`
        + VALUES.filter((v) => cols.some((c) => MUNSELL[gley ? key(c, v, 1) : key(st.page, v, c)])).map((v) => `<b>${v}/</b>`
          + cols.map((c) => (gley ? chipBtn(key(c, v, 1), c === 'N' ? `${v}/` : `${v}/1`, cur) : chipBtn(key(st.page, v, c), `${v}/${c}`, cur))).join('')).join('')
        + '</div>';
      const hex = p && MUNSELL[p.key];
      body.innerHTML = `<div class="pick-row"><span class="pick-label">Soil is</span><div class="picks">
          <button type="button" class="pick" data-moist="1" aria-pressed="${st.moist}">moist</button>
          <button type="button" class="pick" data-moist="0" aria-pressed="${!st.moist}">dry</button></div></div>
        <div class="pick-row"><span class="pick-label">Chart page</span><div class="picks">${[...SOIL, ...Object.keys(GLEY)].map((h) =>
          `<button type="button" class="pick" data-page="${esc(h)}" aria-pressed="${h === st.page}">${esc(h)}</button>`).join('')}</div></div>
        ${grid}
        <p class="pick-preview">${hex ? `<i class="dot big" style="background:${hex}"></i> <strong>${esc(p.key)}</strong> · ` : ''}Screen colours are only approximate. Always match against the chart, on a fresh moist surface in daylight.</p>
        <div class="row wrap pick-add"><button type="button" class="btn small" data-clear="1">Clear box</button></div>`;
    };
    // Tidy a typed code on leaving the box ("10yr4/3" → "10YR 4/3 (moist)"); anything longer is left as typed
    el.addEventListener('change', () => {
      const p = parseMunsell(el.value);
      if (!p || picking || !/^\s*[\d.]*\s*[a-z]+\s*[\d.]+\s*\/\s*[\d.]*\s*(\(?\s*(moist|dry)\s*\)?)?\s*$/i.test(el.value)) return;
      const tidy = `${p.key} (${p.moist ? 'moist' : 'dry'})`;
      if (tidy !== el.value) { picking = true; setValue(el, tidy); picking = false; }
    });
    det.addEventListener('toggle', () => { if (det.open) draw(); });
    el.addEventListener('input', () => {
      const p = parseMunsell(el.value);
      if (p && !picking) { st.page = pageOf(p.hue); st.moist = p.moist; } // typed: jump to that page
      if (det.open) draw();
    });
    body.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const suffix = () => (st.moist ? ' (moist)' : ' (dry)');
      picking = true;
      if (b.dataset.k) setValue(el, b.dataset.k + suffix());
      if (b.dataset.page) st.page = b.dataset.page;
      if (b.dataset.clear) setValue(el, '');
      if (b.dataset.moist) {
        st.moist = b.dataset.moist === '1';
        const p = parseMunsell(el.value);
        if (p) setValue(el, p.key + suffix());
      }
      picking = false;
      draw();
    });
  }
}
