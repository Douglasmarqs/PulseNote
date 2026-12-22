// Clima de onde a pessoa está, para a paisagem do Início (src/day-sky.js).
// A posição vem do próprio aparelho, só depois de a pessoa permitir, e é
// arredondada para cerca de 1 km antes de sair daqui. Fica salva apenas neste
// aparelho, junto com 24 h de previsão, para abrir na hora e sem internet.

const POSITION_FRESH = 30 * 60 * 1000;          // com permissão fixa, confere o lugar a cada 30 min
const POSITION_MAX = 7 * 24 * 60 * 60 * 1000;   // sem ela, o último lugar vale por 7 dias
const RETRY = 15 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

export const RAIN_GEAR = ["guarda", "capa", "folha", "cogumelo"];

const LABELS = { sol: "Sol", calor: "Muito calor", chuva: "Chuva", temporal: "Temporal", frio: "Frio", neve: "Neve", vento: "Vento forte", nublado: "Nublado", neblina: "Neblina" };
const TITLES = { sol: ", com sol", calor: " e muito calor", chuva: ", com chuva lá fora", temporal: ", com temporal lá fora", frio: " e friozinho", neve: ", com neve lá fora", vento: ", com vento forte", nublado: ", céu nublado", neblina: ", com neblina" };

// Da previsão da hora para a cena. Primeiro o que cai do céu, depois os
// extremos (calor, frio, vento) e por fim o céu.
export function describeWeather({ symbol = "", temp = 20, wind = 0 }, { isDay = true } = {}) {
  const kind = symbol.includes("thunder") ? "temporal"
    : symbol.includes("snow") ? "neve"
      : /rain|sleet/.test(symbol) ? "chuva"
        : symbol.startsWith("fog") ? "neblina"
          : temp >= 33 ? "calor"
            : temp <= 12 ? "frio"
              : wind >= 10 ? "vento"
                : symbol.startsWith("cloudy") ? "nublado" : "sol";
  const level = symbol.startsWith("light") ? 1 : symbol.startsWith("heavy") || kind === "temporal" ? 3 : 2;
  const label = kind === "chuva" ? ["Chuva fraca", "Chuva", "Chuva forte"][level - 1]
    : kind === "sol" ? (symbol.startsWith("partlycloudy") ? "Poucas nuvens" : isDay ? "Sol" : "Céu limpo")
      : LABELS[kind];
  const title = kind === "sol" && !isDay ? ", céu limpo" : TITLES[kind];
  return { kind, level, label, title, temp: Math.round(temp) };
}

// Na chuva, uma proteção por dia, em rodízio.
export function rainGear(date = new Date()) {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  return RAIN_GEAR[day % RAIN_GEAR.length];
}

export function hourAt(hours, now = Date.now()) {
  return (hours || []).filter((hour) => hour.t <= now && now - hour.t < 1.5 * HOUR).at(-1) || null;
}

const cut = (value) => Math.round(value * 100) / 100;
const isHour = (hour) => Number.isFinite(hour?.t) && Number.isFinite(hour.temp) && typeof hour.symbol === "string";

// send({ lat, lon }) busca a previsão no servidor; onChange redesenha.
export function createDayWeather({ storageKey, send, onChange }) {
  let busy = false;
  let retryAt = 0;
  let permission = "unknown";

  const read = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey()) || "null");
      return Number.isFinite(saved?.lat) && Number.isFinite(saved.lon) ? saved : null;
    } catch { return null; }
  };
  const write = (value) => {
    try { if (value) localStorage.setItem(storageKey(), JSON.stringify(value)); else localStorage.removeItem(storageKey()); } catch { /* sem armazenamento */ }
  };
  const locate = () => new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: cut(coords.latitude), lon: cut(coords.longitude), at: Date.now() }),
      reject,
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60 * 1000 },
    );
  });
  const checkPermission = async () => {
    let state = "unknown";
    try { state = (await navigator.permissions.query({ name: "geolocation" })).state; } catch { /* sem suporte */ }
    // Negou agora há pouco: não volta a oferecer até reabrir o app (há
    // navegador que responde "prompt" mesmo depois do não).
    if (permission !== "denied" || state === "granted") permission = state;
  };
  const usable = (saved, now) => Boolean(saved) && (permission === "granted" || now - saved.at < POSITION_MAX);
  const load = async (place) => {
    const key = storageKey();
    const { hours, until } = await send({ lat: place.lat, lon: place.lon });
    // Trocou de conta enquanto buscava: não grava na conta errada.
    if (key !== storageKey()) return;
    const list = (Array.isArray(hours) ? hours : []).filter(isHour);
    if (!list.length) throw new Error("weather_empty");
    write({ ...place, hours: list, until: Math.max(Date.now() + 30 * 60 * 1000, Number(until) || 0) });
  };

  return {
    // Hora atual da previsão guardada, ou null (paisagem normal).
    now(at = Date.now()) {
      const saved = read();
      return usable(saved, at) ? hourAt(saved.hours, at) : null;
    },
    // Mostra "Clima daqui"? Só onde dá para pedir e ainda não há um lugar.
    canAsk() {
      return Boolean(globalThis.isSecureContext && navigator.geolocation) && permission !== "denied" && !usable(read(), Date.now());
    },
    // Toque da pessoa: pede a localização. Erros: "denied", "position", "server".
    async enable() {
      if (busy) return;
      busy = true;
      try {
        const place = await locate().catch((error) => {
          if (error?.code === 1) permission = "denied";
          throw Object.assign(new Error("location"), { reason: error?.code === 1 ? "denied" : "position" });
        });
        try { await load(place); } catch {
          write({ ...place, hours: [], until: 0 }); // já permitiu: tenta de novo sozinho
          retryAt = Date.now() + RETRY;
          throw Object.assign(new Error("server"), { reason: "server" });
        }
        await checkPermission();
      } finally { busy = false; }
      onChange();
    },
    // Sem toque e sem janela do sistema: só confere o lugar quando a
    // permissão já está dada, e só busca quando a previsão venceu.
    async refresh() {
      const now = Date.now();
      if (busy || now < retryAt) return;
      busy = true;
      try {
        const before = permission;
        await checkPermission();
        const saved = read();
        if (before !== permission && !saved) onChange();
        if (!usable(saved, now)) return;
        let place = { lat: saved.lat, lon: saved.lon, at: saved.at };
        if (permission === "granted" && now - saved.at > POSITION_FRESH) place = await locate().catch(() => place);
        const moved = place.lat !== saved.lat || place.lon !== saved.lon;
        if (moved || !(saved.until > now) || !hourAt(saved.hours, now)) { await load(place); onChange(); }
        else if (place.at !== saved.at) write({ ...saved, at: place.at });
      } catch { retryAt = Date.now() + RETRY; }
      finally { busy = false; }
    },
    off() { write(null); onChange(); },
  };
}
