"use strict";
// Clima de onde a pessoa está, na paisagem do Início.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { readPoint, readHours, cacheUntil, forecast, cells } = require("../api/weather")._test;
const handler = require("../api/weather");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const load = (name) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pulsenote-clima-")), `${name}.mjs`);
  fs.writeFileSync(file, read(`src/${name}.js`));
  return import(pathToFileURL(file).href);
};
const HOUR = 3600000;
const T0 = Date.UTC(2026, 11, 22, 13);
const upstream = (count = 60) => ({ properties: { timeseries: Array.from({ length: count }, (_, i) => ({
  time: new Date(T0 + i * HOUR).toISOString(),
  data: { instant: { details: { air_temperature: 19.4, wind_speed: 3.2 } }, next_1_hours: { summary: { symbol_code: i ? "rain" : "lightrainshowers_day" } } },
})) } });
const reply = (body, { status = 200, headers = {} } = {}) => ({ ok: status < 300, status, headers: new Headers(headers), json: async () => body });

test("servidor: posição válida, arredondada, e só 24 horas do que a cena usa", () => {
  assert.deepEqual(readPoint({ lat: -23.550519, lon: -46.633309 }), { lat: "-23.55", lon: "-46.63" });
  for (const bad of [null, {}, { lat: "1", lon: 2 }, { lat: 91, lon: 0 }, { lat: 0, lon: NaN }]) assert.equal(readPoint(bad), null);
  const hours = readHours(upstream());
  assert.equal(hours.length, 24);
  assert.deepEqual(hours[0], { t: T0, temp: 19, symbol: "lightrainshowers_day", wind: 3.2 });
  assert.deepEqual(readHours({ properties: { timeseries: [{ time: "x" }, { time: new Date(T0).toISOString(), data: { instant: { details: { air_temperature: 9 } }, next_1_hours: { summary: { symbol_code: "<b>" } } } }] } }), []);
});

test("servidor: guarda pelo menos 3 h, respeita o Expires e se identifica ao MET Norway", async () => {
  assert.equal(cacheUntil(new Date(T0 + HOUR).toUTCString(), T0), T0 + 3 * HOUR);
  assert.equal(cacheUntil(new Date(T0 + 5 * HOUR).toUTCString(), T0), T0 + 5 * HOUR);
  assert.equal(cacheUntil("", T0), T0 + 3 * HOUR);
  cells.clear();
  const calls = [];
  const answers = [reply(upstream(), { headers: { "last-modified": "Tue, 22 Dec 2026 12:00:00 GMT" } }), reply(null, { status: 304 }), reply(null, { status: 429 })];
  const fetchImpl = async (url, options) => { calls.push([url, options.headers]); return answers.shift(); };
  const point = { lat: "-23.55", lon: "-46.63" };
  await forecast(point, { fetchImpl, now: T0 });
  await forecast(point, { fetchImpl, now: T0 + 2 * HOUR });
  assert.equal(calls.length, 1, "não repete antes da hora");
  assert.match(calls[0][0], /^https:\/\/api\.met\.no\/weatherapi\/locationforecast\/2\.0\/compact\?lat=-23\.55&lon=-46\.63$/);
  assert.match(calls[0][1]["User-Agent"], /^PulseNote\/1\.0 https:\/\//);
  const again = await forecast(point, { fetchImpl, now: T0 + 4 * HOUR });
  assert.equal(calls[1][1]["If-Modified-Since"], "Tue, 22 Dec 2026 12:00:00 GMT");
  assert.equal(again.hours.length, 24);
  await assert.rejects(forecast(point, { fetchImpl, now: T0 + 9 * HOUR }), /weather_upstream/);
});

test("servidor: exige POST, conta e posição válida", async () => {
  const run = async (req) => { let out; const res = { setHeader() {}, status(code) { out = { code }; return res; }, json(body) { out.body = body; return res; } }; await handler(req, res); return out; };
  assert.equal((await run({ method: "GET" })).code, 405);
  assert.equal((await run({ method: "POST", headers: {} })).code, 401);
  assert.equal((await run({ method: "POST", headers: { authorization: "Bearer x" }, body: { lat: 200, lon: 0 } })).code, 400);
});

test("previsão vira cena: chuva, temporal, calor, frio, vento, neblina, nublado e sol", async () => {
  const { describeWeather, rainGear, RAIN_GEAR, hourAt } = await load("day-weather");
  const kind = (symbol, temp = 22, wind = 2) => describeWeather({ symbol, temp, wind }).kind;
  assert.equal(kind("lightrainshowers_day"), "chuva");
  assert.equal(kind("heavyrainandthunder"), "temporal");
  assert.equal(kind("sleet"), "chuva");
  assert.equal(kind("lightsnow", 0), "neve");
  assert.equal(kind("fog"), "neblina");
  assert.equal(kind("clearsky_day", 35), "calor");
  assert.equal(kind("clearsky_night", 9), "frio");
  assert.equal(kind("fair_day", 22, 12), "vento");
  assert.equal(kind("cloudy"), "nublado");
  assert.equal(kind("partlycloudy_day"), "sol");
  assert.equal(describeWeather({ symbol: "heavyrain" }).label, "Chuva forte");
  assert.equal(describeWeather({ symbol: "clearsky_night" }, { isDay: false }).label, "Céu limpo");
  const week = [1, 2, 3, 4].map((day) => rainGear(new Date(2027, 0, day, 23)));
  assert.deepEqual([...week].sort(), [...RAIN_GEAR].sort(), "uma proteção diferente por dia");
  const hours = [{ t: T0 }, { t: T0 + HOUR }];
  assert.equal(hourAt(hours, T0 + 0.5 * HOUR).t, T0);
  assert.equal(hourAt(hours, T0 + 9 * HOUR), null, "previsão vencida não aparece como atual");
});

test("cada clima desenha a sua cena; à noite ele dorme, menos no temporal", async () => {
  const { daySkyHtml, skyAt, skyTitle } = await load("day-sky");
  const day = skyAt(new Date(2026, 11, 22, 11));
  const night = skyAt(new Date(2026, 11, 22, 22));
  for (const gear of ["guarda", "capa", "folha", "cogumelo"]) {
    const html = daySkyHtml(day, { kind: "chuva", level: 2, gear });
    assert.match(html, /data-weather="chuva"/);
    assert.match(html, /sky-gear/);
    assert.doesNotMatch(html, /undefined|NaN/);
  }
  for (const kind of ["sol", "calor", "temporal", "frio", "neve", "vento", "nublado", "neblina"]) {
    for (const sky of [day, night]) assert.doesNotMatch(daySkyHtml(sky, { kind, level: 2, gear: "guarda" }), /undefined|NaN/);
    assert.match(daySkyHtml(day, { kind, level: 2, gear: "guarda" }), /sky-gear/, kind);
  }
  assert.doesNotMatch(daySkyHtml(night, { kind: "sol", level: 2 }), /sky-gear/);
  assert.match(daySkyHtml(night, { kind: "temporal", level: 3 }), /is-up/);
  assert.equal(skyTitle(night, { title: ", com chuva lá fora" }), "Noite livre, com chuva lá fora");
  assert.equal(skyTitle(day), "Dia livre por aqui");
});

// Aparelho de mentira para o fluxo de permissão.
function phone({ state = "prompt", lat = -23.550519, lon = -46.633309, code = 0 } = {}) {
  const store = new Map();
  const self = { state, lat, lon, code, asked: 0, sent: [], changes: 0, fail: false, store };
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  globalThis.isSecureContext = true;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    permissions: { query: async () => ({ state: self.state }) },
    geolocation: { getCurrentPosition(ok, no) { self.asked += 1; if (self.code) no({ code: self.code }); else ok({ coords: { latitude: self.lat, longitude: self.lon } }); } },
  } });
  self.options = { storageKey: () => "k", onChange: () => { self.changes += 1; }, send: async (place) => {
    self.sent.push(place);
    if (self.fail) throw new Error("fora");
    return { hours: [{ t: Date.now() - 60000, temp: 19, symbol: "rain", wind: 2 }], until: Date.now() + 3 * HOUR };
  } };
  return self;
}

test("a localização só é pedida no toque; depois o clima se atualiza sozinho", async () => {
  const { createDayWeather } = await load("day-weather");
  const device = phone();
  const weather = createDayWeather(device.options);
  await weather.refresh();
  assert.equal(device.asked, 0, "abrir o app não pede localização");
  assert.equal(weather.canAsk(), true);
  await weather.enable();
  assert.deepEqual(device.sent, [{ lat: -23.55, lon: -46.63 }], "sai do aparelho já arredondada");
  assert.equal(weather.now().symbol, "rain");
  assert.equal(weather.canAsk(), false);
  await weather.refresh();
  assert.equal(device.sent.length, 1, "previsão ainda vale: não busca de novo");
  // Com permissão fixa, 40 min depois a pessoa está em outro lugar.
  device.state = "granted"; device.lat = -22.9; device.lon = -43.2;
  device.store.set("k", JSON.stringify({ ...JSON.parse(device.store.get("k")), at: Date.now() - 40 * 60000 }));
  await weather.refresh();
  assert.deepEqual(device.sent.at(-1), { lat: -22.9, lon: -43.2 });
  weather.off();
  assert.equal(device.store.size, 0);
  assert.equal(weather.now(), null);
});

test("negou, sem sinal ou servidor fora: a paisagem normal continua", async () => {
  const { createDayWeather } = await load("day-weather");
  const denied = phone({ code: 1 });
  const first = createDayWeather(denied.options);
  await assert.rejects(first.enable(), (error) => error.reason === "denied");
  assert.equal(first.canAsk(), false, "não insiste");
  await first.refresh(); // o navegador ainda responde "prompt"
  assert.equal(first.canAsk(), false);
  const lost = createDayWeather(phone({ code: 3 }).options);
  await assert.rejects(lost.enable(), (error) => error.reason === "position");
  assert.equal(lost.canAsk(), true);
  const down = phone();
  down.fail = true;
  const third = createDayWeather(down.options);
  await assert.rejects(third.enable(), (error) => error.reason === "server");
  assert.equal(third.now(), null);
  await third.refresh();
  assert.equal(down.sent.length, 1, "espera antes de tentar de novo");
});

test("permissão liberada só para o próprio app, crédito e privacidade", () => {
  assert.match(read("vercel.json"), /geolocation=\(self\)/);
  assert.match(read("src/note-vault-ui.js"), /MET Norway<\/a>[\s\S]*CC BY 4\.0/);
  assert.match(read("src/day-sky.css"), /body:has\(> \.pn-vault\) #pwaInstallBanner/);
  assert.match(read("src/privacy.html"), /Localização \(opcional\)/);
  assert.match(read("src/sw.js"), /"\/src\/day-weather\.js"/);
  assert.match(read("src/app.js"), /localStorage\.removeItem\(`pulsenote:weather:\$\{account\.uid\}`\)/);
});
