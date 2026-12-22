"use strict";

// Clima de onde a pessoa está, para a paisagem do Início.
// O app manda a posição já arredondada (2 casas, cerca de 1 km) no corpo do
// pedido, nunca no endereço, para não ficar em registro de URL. Aqui ela só
// serve para buscar a previsão: não é ligada à conta nem gravada no banco.
//
// Fonte: MET Norway (api.met.no), livre para uso comercial com crédito
// (CC BY 4.0). Regras deles que este arquivo cumpre: User-Agent com o site,
// no máximo 4 casas decimais, não repetir antes do "Expires" e guardar pelo
// menos 3 h fora dos países nórdicos. Por isso vão 24 horas de previsão de
// uma vez: o app mostra a hora certa sem pedir de novo.

const { getAdmin } = require("./_lib/admin");
const { appBaseUrl } = require("./_lib/billing");
const { hitRateLimit, sendRateLimited } = require("./_lib/rateLimit");

const FORECAST_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const MIN_CACHE_MS = 3 * 60 * 60 * 1000;
const MAX_CACHE_MS = 12 * 60 * 60 * 1000;
const HOURS = 24;
const MAX_CELLS = 200;
const cells = new Map(); // só na memória desta instância

function readPoint(body) {
  const { lat, lon } = body || {};
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat: lat.toFixed(2), lon: lon.toFixed(2) };
}

// Uma linha por hora, só com o que a cena usa.
function readHours(data) {
  const series = Array.isArray(data?.properties?.timeseries) ? data.properties.timeseries : [];
  const hours = [];
  for (const item of series) {
    const t = Date.parse(item?.time);
    const now = item?.data?.instant?.details || {};
    const next = item?.data?.next_1_hours || {};
    const symbol = String(next.summary?.symbol_code || "");
    if (!Number.isFinite(t) || !Number.isFinite(now.air_temperature) || !/^[a-z_]{3,60}$/.test(symbol)) continue;
    hours.push({ t, temp: Math.round(now.air_temperature), symbol, wind: Number(now.wind_speed) || 0 });
    if (hours.length >= HOURS) break;
  }
  return hours;
}

function cacheUntil(expires, now) {
  const at = Date.parse(expires || "");
  return Math.min(now + MAX_CACHE_MS, Math.max(now + MIN_CACHE_MS, Number.isFinite(at) ? at : 0));
}

async function forecast(point, { fetchImpl = fetch, now = Date.now(), timeoutMs = 7000 } = {}) {
  const key = `${point.lat},${point.lon}`;
  const saved = cells.get(key);
  if (saved && saved.until > now) return saved;
  const headers = { "User-Agent": `PulseNote/1.0 ${appBaseUrl()}`, Accept: "application/json" };
  if (saved?.modified) headers["If-Modified-Since"] = saved.modified;
  const response = await fetchImpl(`${FORECAST_URL}?lat=${point.lat}&lon=${point.lon}`, { headers, signal: AbortSignal.timeout(timeoutMs) });
  let cell;
  if (response.status === 304 && saved) {
    cell = { ...saved, until: cacheUntil(response.headers.get("expires"), now) };
  } else {
    if (!response.ok) throw Object.assign(new Error("weather_upstream"), { status: response.status });
    const hours = readHours(await response.json());
    if (!hours.length) throw new Error("weather_empty");
    cell = { hours, until: cacheUntil(response.headers.get("expires"), now), modified: response.headers.get("last-modified") || "" };
  }
  cells.delete(key);
  cells.set(key, cell);
  if (cells.size > MAX_CELLS) cells.delete(cells.keys().next().value);
  return cell;
}

module.exports = async function weather(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
  const authorization = req.headers?.authorization || "";
  if (!authorization.startsWith("Bearer ")) return res.status(401).json({ error: "unauthorized" });
  const point = readPoint(req.body);
  if (!point) return res.status(400).json({ error: "invalid_location" });

  let firebase;
  let decoded;
  try {
    firebase = getAdmin();
    decoded = await firebase.auth().verifyIdToken(authorization.slice(7));
  } catch (error) {
    const denied = error.code?.startsWith("auth/");
    if (!denied) console.error("weather_auth_unavailable", { code: String(error?.code || "unknown").slice(0, 80) });
    return res.status(denied ? 401 : 500).json({ error: denied ? "unauthorized" : "internal_error" });
  }
  const gate = await hitRateLimit(firebase.firestore(), `weather_${decoded.uid}`, { limit: 20, windowMs: 60 * 60 * 1000 });
  if (!gate.ok) return sendRateLimited(res, gate);

  try {
    const { hours, until } = await forecast(point);
    return res.status(200).json({ hours, until });
  } catch (error) {
    // Sem a posição no registro: só o motivo.
    console.error("weather_unavailable", { status: error?.status || 0, reason: String(error?.name || "Error") });
    return res.status(502).json({ error: "weather_unavailable" });
  }
};

module.exports._test = { readPoint, readHours, cacheUntil, forecast, cells };
