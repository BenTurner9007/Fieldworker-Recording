// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The weather forecast for the site, on the H&S tab. From Open-Meteo (open-meteo.com: free, no key;
// in the UK it uses the Met Office's own model). Only the site's position is sent, rounded to about
// 1 km. The last forecast is kept on the phone, so it still shows with no signal (with its age).

import { fromGridRef } from './osgb.js';
import { bngToWgs84 } from './basemap.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const FRESH_MS = 60 * 60 * 1000; // fetch again after an hour
const KEY = 'fw:weather:';

// WMO weather codes → words and a picture
const CODES = [
  [[0], 'Clear', '☀️'], [[1], 'Mostly clear', '🌤️'], [[2], 'Partly cloudy', '⛅'], [[3], 'Overcast', '☁️'],
  [[45, 48], 'Fog', '🌫️'], [[51, 53, 55], 'Drizzle', '🌦️'], [[56, 57], 'Freezing drizzle', '🌧️'],
  [[61], 'Light rain', '🌦️'], [[63], 'Rain', '🌧️'], [[65], 'Heavy rain', '🌧️'], [[66, 67], 'Freezing rain', '🌧️'],
  [[71, 73, 75, 77], 'Snow', '🌨️'], [[80], 'Showers', '🌦️'], [[81], 'Heavy showers', '🌧️'], [[82], 'Violent showers', '🌧️'],
  [[85, 86], 'Snow showers', '🌨️'], [[95], 'Thunderstorms', '⛈️'], [[96, 99], 'Thunderstorms with hail', '⛈️'],
];
export const describe = (code) => { const c = CODES.find(([cs]) => cs.includes(Number(code))); return c ? { text: c[1], icon: c[2] } : { text: '', icon: '' }; };
const THUNDER = (code) => Number(code) >= 95;

/** Where the site is (lat, lon), rounded to 2 decimal places: the project's grid reference, else its records' GPS. */
export function siteLatLon(project, records = []) {
  const at = fromGridRef(project?.ngr);
  let ll = at ? bngToWgs84(at.easting, at.northing) : null;
  if (!ll) {
    const pts = records.filter((r) => !r.deleted && Number.isFinite(r.location?.lat) && Number.isFinite(r.location?.lon));
    if (pts.length) ll = [pts.reduce((s, r) => s + r.location.lat, 0) / pts.length, pts.reduce((s, r) => s + r.location.lon, 0) / pts.length];
  }
  return ll ? ll.map((v) => Math.round(v * 100) / 100) : null;
}

/** The forecast: { data, at, stale } (stale: kept from before, couldn't fetch a new one), or null. */
export async function getForecast([lat, lon], { force = false } = {}) {
  const key = `${KEY}${lat},${lon}`;
  let kept = null;
  try { kept = JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* none */ }
  if (kept && !force && Date.now() - kept.at < FRESH_MS) return { ...kept, stale: false };
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,sunrise,sunset'
    + '&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_gusts_10m'
    + '&timezone=Europe%2FLondon&wind_speed_unit=mph&forecast_days=4';
  try {
    if (!navigator.onLine) throw new Error('offline');
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const out = { data, at: Date.now() };
    try { localStorage.setItem(key, JSON.stringify(out)); } catch { /* full */ }
    return { ...out, stale: false };
  } catch {
    return kept ? { ...kept, stale: true } : null;
  }
}

/** Things worth a thought before work, from the forecast for one day. */
export function warnings(d) {
  const w = [];
  if (THUNDER(d.code)) w.push(['⚡', 'Thunderstorms forecast: stop work and get off open ground and plant at the first thunder; wait 30 minutes after the last.']);
  if (d.gust >= 40) w.push(['💨', `Gusts up to ${Math.round(d.gust)} mph: check lifting, loose fencing, signs and spoil heaps.`]);
  if (d.rain >= 10 || (d.rainChance >= 80 && d.rain >= 5)) w.push(['🌧️', `${Math.round(d.rain)} mm of rain: expect water in the trenches and soft, unstable sides; check edges before going in.`]);
  if (d.max >= 27) w.push(['🌡️', `Up to ${Math.round(d.max)}°C: water, shade, sun cream and breaks.`]);
  if (d.min <= 0) w.push(['❄️', `Down to ${Math.round(d.min)}°C: frost and ice on ramps, boards and ladders; cold-weather breaks.`]);
  return w;
}

const dayName = (iso, i) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' }));
const range = (a, b) => { const lo = Math.round(a), hi = Math.round(b); return lo < 0 ? `${lo} to ${hi}°C` : `${lo}–${hi}°C`; };
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

/** The weather card. fc: from getForecast(). */
export function weatherHTML(fc) {
  const D = fc.data.daily, H = fc.data.hourly;
  const days = D.time.map((t, i) => ({ date: t, code: D.weather_code[i], max: D.temperature_2m_max[i], min: D.temperature_2m_min[i],
    rain: D.precipitation_sum[i] ?? 0, rainChance: D.precipitation_probability_max[i] ?? 0, wind: D.wind_speed_10m_max[i], gust: D.wind_gusts_10m_max[i],
    sunrise: D.sunrise?.[i]?.slice(11, 16), sunset: D.sunset?.[i]?.slice(11, 16) }));
  // The next 12 hours (from the hour now, in UK time as Open-Meteo gives it)
  const nowKey = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/London' }).slice(0, 13).replace(' ', 'T');
  const start = Math.max(0, H.time.findIndex((t) => t.slice(0, 13) >= nowKey));
  const hours = H.time.slice(start, start + 12).map((t, k) => {
    const i = start + k;
    return { hour: t.slice(11, 13), code: H.weather_code[i], temp: H.temperature_2m[i], chance: H.precipitation_probability[i] ?? 0, rain: H.precipitation[i] ?? 0, gust: H.wind_gusts_10m[i] };
  });
  const today = days[0], tomorrow = days[1];
  const warn = [...warnings(today).map((w) => [...w, 'Today']), ...(tomorrow ? warnings(tomorrow).map((w) => [...w, 'Tomorrow']) : [])];
  const t = describe(today.code);
  return `
    <div class="wx-now">
      <span class="wx-big" aria-hidden="true">${t.icon}</span>
      <div><strong>${esc(t.text)}</strong>, ${range(today.min, today.max)}
        <small>Rain ${today.rainChance}% (${today.rain.toFixed(1)} mm) · wind ${Math.round(today.wind)} mph, gusts ${Math.round(today.gust)} mph${today.sunset ? ` · sunset ${esc(today.sunset)}` : ''}</small></div>
    </div>
    ${warn.length ? `<ul class="wx-warn">${warn.map(([i, text, when]) => `<li><span aria-hidden="true">${i}</span> <strong>${when}:</strong> ${esc(text)}</li>`).join('')}</ul>` : ''}
    ${hours.length ? `<div class="wx-hours" role="table" aria-label="The next 12 hours">${hours.map((h) => `
      <div class="wx-h" role="row" title="${esc(describe(h.code).text)}; gusts ${Math.round(h.gust)} mph">
        <span role="cell">${esc(h.hour)}</span><span role="cell" aria-hidden="true">${describe(h.code).icon}</span>
        <span role="cell">${Math.round(h.temp)}°</span>
        <span role="cell" class="wx-rain"><i style="height:${Math.min(100, h.chance)}%"></i><b>${h.chance}%</b></span></div>`).join('')}</div>` : ''}
    <table class="wx-days"><thead><tr><th></th><th></th><th class="num">Temp</th><th class="num">Rain</th><th class="num">Gusts (mph)</th></tr></thead><tbody>${days.slice(1).map((d, i) => { const x = describe(d.code); return `
      <tr><th scope="row">${esc(dayName(d.date, i + 1))}</th><td><span aria-hidden="true">${x.icon}</span> <small>${esc(x.text)}</small></td>
        <td class="num">${range(d.min, d.max)}</td><td class="num">💧 ${d.rainChance}%</td><td class="num">💨 ${Math.round(d.gust)}</td></tr>`; }).join('')}</tbody></table>
    <p class="muted small">${fc.stale ? `<strong>No signal: this forecast is from ${ago(fc.at)}.</strong> ` : `Updated ${ago(fc.at)}. `}Forecast from <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (Met Office model) for the site's grid reference. Check the Met Office for weather warnings.</p>`;
}

/** Fill a box with the site's forecast (and a Refresh button). */
export async function showWeather($box, project, records, { force = false } = {}) {
  if (!$box) return;
  const ll = siteLatLon(project, records);
  if (!ll) {
    $box.innerHTML = '<p class="muted small">Add the site\'s <strong>Central NGR</strong> in the project details (More → Setup) to see the weather forecast here.</p>';
    return;
  }
  if (!$box.innerHTML.trim()) $box.innerHTML = '<p class="muted small">Getting the forecast…</p>';
  const fc = await getForecast(ll, { force });
  if (!$box.isConnected) return;
  if (!fc) { $box.innerHTML = '<p class="muted small">No forecast yet: it needs signal the first time.</p>'; return; }
  try {
    $box.innerHTML = weatherHTML(fc);
  } catch {
    $box.innerHTML = '<p class="muted small">The forecast couldn\'t be read. Try again later.</p>';
  }
}
