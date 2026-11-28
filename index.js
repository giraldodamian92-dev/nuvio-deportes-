const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

const KEY = Buffer.from("l9K5bT5xC1wP7pK1", "utf8");
const IV  = Buffer.from("k5K4nN7oU8hL6l19", "utf8");
const DEFAULT_POSTER = "https://sport-zfy.com/wp-content/uploads/2026/02/Live_events.png";

const RAW_SOURCES = [
  "https://axsp.pages.dev/playlist.txt",
  "https://fawasp.pages.dev/playlist.txt",
  "https://raw.githubusercontent.com/drmlive/fancode-live-events/refs/heads/main/fancode.m3u",
  "https://raw.githubusercontent.com/drmlive/sliv-live-events/refs/heads/main/sonyliv.m3u",
  "https://raw.githubusercontent.com/siam3310/cdn-tv/refs/heads/main/siamcdnplaylist.m3u",
  "https://cdn-toffee-playlist.pages.dev/ott_navigator.m3u",
  "https://raw.githubusercontent.com/omarmourmiydghjd/main/refs/heads/main/usawe.m3u"
];

const EXCLUDE_KEYWORDS = [
  "formula 1", "f1", "motogp", "cricket", "ipl", "t20", "odi", "test match",
  "rugby", "nfl", "nba", "mlb", "nhl", "tennis", "atp", "wta", "golf", "pga",
  "wwe", "ufc", "boxing", "mma", "fiba", "basketball", "baseball", "hockey",
  "horse", "rally", "snooker", "darts", "cycling", "swimming", "volleyball"
];

const FOOTBALL_KEYWORDS = [
  "vs", "fc", "cf", "united", "city", "real ", "barcelona", "atletico", "madrid",
  "premier", "laliga", "la liga", "serie a", "bundesliga", "ligue 1", "champions",
  "europa league", "libertadores", "sudamericana", "liga betplay", "liga mx",
  "selección", "seleccion", "world cup", "mundial", "copa", "football", "futbol",
  "fútbol", "soccer", "espn", "tnt sports", "dazn", "win sports", "tudn", "dsports",
  "directv", "movistar", "fox sports", "tyc", "gol ", "bein", "sky sports", "efl",
  "premiership", "eredivisie", "primeira", "brasileirao", "argentina", "colombia", "disney"
];

let cacheData = null;
let cacheTime = 0;

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

function decryptAesCbc(base64Str) {
  const clean = base64Str.replace(/^\uFEFF/, "").replace(/[^A-Za-z0-9+/=]/g, "");
  const decipher = crypto.createDecipheriv("aes-128-cbc", KEY, IV);
  let decrypted = decipher.update(clean, "base64", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

function isSpanish(text) {
  return /\b(es|esp|español|espanol|latino|lat|win sports|tudn|dsports|directv|tyc|gol|movistar|espn deportes|fox deportes|telemundo|univision|vix|tnt sports|claro|caracol|rcn|disney|star\+|canal 5|azteca)\b/i.test(text);
}

function detectLanguageLabel(text) {
  const full = text.toLowerCase();
  if (isSpanish(full)) return "🇪🇸/🇲🇽 Español Latino";
  if (/\b(pt|br|portugues|sportv|premiere|globo|band|caze)\b/i.test(full)) return "🇧🇷 Portugués";
  if (/\b(fr|francais|canal\+|rmc|bein fr)\b/i.test(full)) return "🇫🇷 Francés";
  if (/\b(it|italiano|sky sport it|dazn it)\b/i.test(full)) return "🇮🇹 Italiano";
  if (/\b(de|deutsch|sky sport de|dazn de)\b/i.test(full)) return "🇩🇪 Alemán";
  if (/\b(ar|arabic|bein ar|ssc)\b/i.test(full)) return "🇸🇦 Árabe";
  if (/\b(en|eng|english|uk|usa|sky sports|tnt|bt|nbc|cbs|peacock|paramount|tsn|fancode|sonyliv)\b/i.test(full)) return "🇺🇸/🇬🇧 Inglés";
  return "🌐 Multi / Internacional";
}

function detectNetworkName(rawName, groupName, url) {
  const combined = `${rawName} ${groupName} ${url}`;
  const patterns = [
    [/disney\+?/i, "Disney+"],
    [/espn\s*deportes/i, "ESPN Deportes"],
    [/espn\s*premium/i, "ESPN Premium"],
    [/espn\s*extra/i, "ESPN Extra"],
    [/espn\s*2/i, "ESPN 2"],
    [/espn\s*3/i, "ESPN 3"],
    [/espn\s*4/i, "ESPN 4"],
    [/\bespn\b/i, "ESPN"],
    [/fox\s*sports\s*premium/i, "Fox Sports Premium"],
    [/fox\s*sports\s*2/i, "Fox Sports 2"],
    [/fox\s*sports\s*3/i, "Fox Sports 3"],
    [/fox\s*deportes/i, "Fox Deportes"],
    [/fox\s*sports/i, "Fox Sports"],
    [/tnt\s*sports/i, "TNT Sports"],
    [/win\s*sports\+?/i, "Win Sports+"],
    [/\btudn\b/i, "TUDN"],
    [/dsports|directv/i, "DSports (DirecTV)"],
    [/tyc\s*sports/i, "TyC Sports"],
    [/movistar/i, "Movistar+"],
    [/dazn/i, "DAZN"],
    [/bein\s*sports/i, "beIN Sports"],
    [/sky\s*sports/i, "Sky Sports"],
    [/gol\s*tv|gol\s*play/i, "GOL TV"],
    [/telemundo/i, "Telemundo"],
    [/vix/i, "ViX"],
    [/paramount/i, "Paramount+"],
    [/peacock/i, "Peacock"],
    [/fancode/i, "FanCode"],
    [/sonyliv|sony\s*ten/i, "SonyLIV"],
    [/toffee/i, "Toffee TV"],
    [/canal\s*5/i, "Canal 5 MX"]
  ];

  for (const [regex, label] of patterns) {
    if (regex.test(combined)) return label;
  }

  // Si hay texto entre paréntesis o después de " - " o " | ", usarlo como nombre del canal
  const bracketMatch = rawName.match(/[\[\(]([^\]\)]+)[\]\)]/);
  if (bracketMatch && bracketMatch[1].length <= 28) return bracketMatch[1].trim();

  if (groupName && groupName.length <= 28 && !/live|events|playlist/i.test(groupName)) {
    return groupName.trim();
  }

  return "Señal HD Directa";
}

// Normaliza el nombre del partido para agrupar todas sus opciones en una sola tarjeta
function normalizeEventKey(rawName) {
  let clean = rawName
    .replace(/^(🇪🇸|🇺🇸|🇬🇧|🇧🇷|🔴|⚽|📺)\s*/g, "")
    .replace(/[\[\(].*?[\]\)]/g, "") // quitar etiquetas [ESPN], (HD), (ES)
    .replace(/\b(fhd|hd|sd|4k|uhd|1080p|720p|en vivo|live|ch\s*\d+|opcion\s*\d+|opción\s*\d+|server\s*\d+|servidor\s*\d+|espn\d*|fox\s*sports\d*|tnt\s*sports|tudn|dsports|win\s*sports\+?)\b/gi, "")
    .replace(/\s+[-|:]\s+.*$/, "") // quitar sufijos tipo " - ESPN 2"
    .replace(/[^a-z0-9áéíóúñ\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  return clean || rawName.toLowerCase().trim();
}

function cleanDisplayTitle(rawName) {
  return rawName
    .replace(/^(🇪🇸|🇺🇸|🇬🇧|🇧🇷|🔴|⚽|📺)\s*/g, "")
    .replace(/[\[\(](fhd|hd|sd|4k|1080p|720p|ch\s*\d+|server\s*\d+)[\]\)]/gi, "")
    .replace(/\s+---\s+CH\s*\d+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isFootballOnly(name, group) {
  const full = `${name} ${group}`.toLowerCase();
  if (EXCLUDE_KEYWORDS.some(k => full.includes(k))) return false;
  return FOOTBALL_KEYWORDS.some(k => full.includes(k));
}

function classifyLeague(name, group) {
  const full = `${name} ${group}`.toLowerCase();
  if (isSpanish(full) && !/\bvs\b|\bv\b/.test(full)) {
    return "📺 Canales de Fútbol en Español";
  }
  if (/laliga|la liga|real madrid|barcelona|atletico|sevilla|betis|villarreal|athletic|valencia|girona|espanyol|celta|getafe|osasuna|mallorca|rayo|alaves|las palmas|leganes|valladolid|copa del rey|malaga/.test(full)) {
    return "🇪🇸 LaLiga y Fútbol Español";
  }
  if (/premier|efl|championship|arsenal|chelsea|liverpool|manchester|tottenham|newcastle|aston villa|west ham|brighton|everton|fulham|brentford|crystal palace|wolves|bournemouth|nottingham|leicester|ipswich|southampton|rangers|celtic|premiership|motherwell|hibernian/.test(full)) {
    return "🏴󠁧󠁢󠁥󠁮󠁧󠁿 Premier League y Fútbol Británico";
  }
  if (/serie a|juventus|inter|milan|napoli|roma|lazio|atalanta|fiorentina|bologna|torino|bundesliga|bayern|dortmund|leverkusen|leipzig|stuttgart|frankfurt|ligue 1|psg|paris|marseille|monaco|lyon|lille|angers|lens/.test(full)) {
    return "🇪🇺 Serie A, Bundesliga y Ligue 1";
  }
  if (/champions|europa league|conference|libertadores|sudamericana|copa america|mundial|world cup|eliminatorias|uefa|fifa|caf|afc/.test(full)) {
    return "🏆 Copas Internacionales y Selecciones";
  }
  if (/liga mx|betplay|colombia|argentina|boca|river|racing|independiente|san lorenzo|brasileirao|flamengo|palmeiras|corinthians|sao paulo|america|chivas|cruz azul|tigres|monterrey|mls|inter miami/.test(full)) {
    return "🌎 Fútbol Latinoamericano y MLS";
  }
  return "⚽ Otros Partidos de Fútbol en Vivo";
}

function parseM3U(m3uContent) {
  const lines = m3uContent.split(/\r?\n/);
  const list = [];
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("#EXTINF:")) {
      const nameMatch = line.match(/,(.*)$/);
      const logoMatch = line.match(/tvg-logo="([^"]*)"/i);
      const groupTitleMatch = line.match(/group-title="([^"]*)"/i);

      current = {
        name: nameMatch ? nameMatch[1].trim() : "Partido en vivo",
        logo: (logoMatch && logoMatch[1]) ? logoMatch[1].trim() : DEFAULT_POSTER,
        subGroup: (groupTitleMatch && groupTitleMatch[1]) ? groupTitleMatch[1].trim() : "",
        headers: {}
      };
    } else if (line.startsWith("#EXTVLCOPT:") && current) {
      const opt = line.replace("#EXTVLCOPT:", "").trim();
      if (opt.startsWith("http-user-agent=")) current.headers["User-Agent"] = opt.replace("http-user-agent=", "");
      if (opt.startsWith("http-referrer=")) current.headers["Referer"] = opt.replace("http-referrer=", "");
    } else if (line.startsWith("#KODIPROP:inputstream.adaptive.stream_headers=") && current) {
      const rawH = line.replace("#KODIPROP:inputstream.adaptive.stream_headers=", "").trim();
      for (const pair of rawH.split("&")) {
        const [k, v] = pair.split("=");
        if (k && v) current.headers[k.trim()] = decodeURIComponent(v.trim());
      }
    } else if (!line.startsWith("#") && current) {
      const [streamUrl, pipeHeaders] = line.split("|");
      current.url = streamUrl.trim();
      if (pipeHeaders) {
        for (const pair of pipeHeaders.split("&")) {
          const [k, v] = pair.split("=");
          if (k && v) current.headers[k.trim()] = decodeURIComponent(v.trim());
        }
      }
      if (current.url && current.url.startsWith("http")) {
        list.push(current);
      }
      current = null;
    }
  }
  return list;
}

// Inspección rápida en tiempo real de idioma y resolución del manifiesto .m3u8 / .mpd
const LANG_ISO = {
  es: "🇪🇸/🇲🇽 Español (Pista real)",
  spa: "🇪🇸/🇲🇽 Español (Pista real)",
  en: "🇺🇸/🇬🇧 Inglés (Pista real)",
  eng: "🇺🇸/🇬🇧 Inglés (Pista real)",
  pt: "🇧🇷 Portugués (Pista real)",
  por: "🇧🇷 Portugués (Pista real)",
  fr: "🇫🇷 Francés (Pista real)",
  it: "🇮🇹 Italiano (Pista real)",
  de: "🇩🇪 Alemán (Pista real)",
  ar: "🇸🇦 Árabe (Pista real)"
};

async function probeStreamDetails(option) {
  const fallbackLang = detectLanguageLabel(`${option.rawName} ${option.subGroup} ${option.network}`);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);

  try {
    const res = await fetch(option.url, {
      headers: {
        "User-Agent": option.headers["User-Agent"] || "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36",
        ...(option.headers["Referer"] ? { Referer: option.headers["Referer"] } : {})
      },
      signal: controller.signal
    });

    if (!res.ok) {
      return { alive: false, lang: fallbackLang, quality: "HD" };
    }

    const body = await res.text();
    const langs = new Set();
    let maxHeight = 0;

    if (body.includes("#EXTM3U")) {
      for (const m of body.matchAll(/TYPE=AUDIO[^\n]*LANGUAGE="([^"]+)"/gi)) {
        const code = m[1].toLowerCase().split("-")[0];
        langs.add(LANG_ISO[code] || `🎙️ ${m[1].toUpperCase()}`);
      }
      for (const m of body.matchAll(/RESOLUTION=\d+x(\d+)/gi)) {
        const h = parseInt(m[1], 10);
        if (h > maxHeight) maxHeight = h;
      }
    }

    if (body.includes("<MPD")) {
      for (const m of body.matchAll(/contentType="audio"[^>]*lang="([^"]+)"/gi)) {
        const code = m[1].toLowerCase().split("-")[0];
        langs.add(LANG_ISO[code] || `🎙️ ${m[1].toUpperCase()}`);
      }
      for (const m of body.matchAll(/height="(\d+)"/gi)) {
        const h = parseInt(m[1], 10);
        if (h > maxHeight) maxHeight = h;
      }
    }

    let quality = "HD 720p/1080p";
    if (maxHeight >= 2160) quality = "4K UHD (2160p)";
    else if (maxHeight >= 1080) quality = "1080p Full HD";
    else if (maxHeight >= 720) quality = "720p HD";
    else if (maxHeight > 0) quality = `${maxHeight}p SD`;

    return {
      alive: true,
      lang: langs.size > 0 ? Array.from(langs).join(" + ") : fallbackLang,
      quality
    };
  } catch {
    return { alive: true, lang: fallbackLang, quality: "HD Directo" };
  } finally {
    clearTimeout(timeout);
  }
}

async function getFootballCatalogs() {
  if (cacheData && Date.now() - cacheTime < 180000) {
    return cacheData;
  }

  const allRawItems = [];

  await Promise.all(
    RAW_SOURCES.map(async (url) => {
      try {
        const plRes = await fetch(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36"
          }
        });
        let m3uText = (await plRes.text()).trim();
        if (!m3uText.startsWith("#EXTM3U") && !m3uText.startsWith("[") && !m3uText.startsWith("{")) {
          try { m3uText = decryptAesCbc(m3uText); } catch (_) {}
        }
        allRawItems.push(...parseM3U(m3uText));
      } catch (_) {}
    })
  );

  const leagueOrder = [
    "📺 Canales de Fútbol en Español",
    "🇪🇸 LaLiga y Fútbol Español",
    "🏴󠁧󠁢󠁥󠁮󠁧󠁿 Premier League y Fútbol Británico",
    "🇪🇺 Serie A, Bundesliga y Ligue 1",
    "🏆 Copas Internacionales y Selecciones",
    "🌎 Fútbol Latinoamericano y MLS",
    "⚽ Otros Partidos de Fútbol en Vivo"
  ];

  // Agrupar múltiples opciones/servidores dentro del mismo evento
  const groupedByLeague = new Map();
  for (const title of leagueOrder) groupedByLeague.set(title, new Map());

  const seenUrls = new Set();

  for (const item of allRawItems) {
    if (seenUrls.has(item.url)) continue;
    if (!isFootballOnly(item.name, item.subGroup)) continue;
    seenUrls.add(item.url);

    const league = classifyLeague(item.name, item.subGroup);
    const eventKey = normalizeEventKey(item.name);
    const spanish = isSpanish(`${item.name} ${item.subGroup}`);
    const network = detectNetworkName(item.name, item.subGroup, item.url);

    const leagueMap = groupedByLeague.get(league);
    if (!leagueMap.has(eventKey)) {
      leagueMap.set(eventKey, {
        title: cleanDisplayTitle(item.name),
        logo: item.logo || DEFAULT_POSTER,
        league,
        hasSpanish: spanish,
        options: []
      });
    }

    const eventObj = leagueMap.get(eventKey);
    if (spanish) eventObj.hasSpanish = true;
    if (eventObj.logo === DEFAULT_POSTER && item.logo && item.logo !== DEFAULT_POSTER) {
      eventObj.logo = item.logo;
    }

    eventObj.options.push({
      rawName: item.name,
      subGroup: item.subGroup,
      network,
      isSpanish: spanish,
      url: item.url,
      headers: item.headers
    });
  }

  const results = [];
  for (const [category, eventsMap] of groupedByLeague.entries()) {
    const events = Array.from(eventsMap.values());
    if (events.length === 0) continue;

    // Ordenar dentro de cada evento: primero opciones en español
    for (const ev of events) {
      ev.options.sort((a, b) => (b.isSpanish ? 1 : 0) - (a.isSpanish ? 1 : 0));
      ev.displayName = ev.hasSpanish ? `🇪🇸 ${ev.title}` : ev.title;
    }

    // Ordenar eventos: primero los que tienen transmisión en español
    events.sort((a, b) => (b.hasSpanish ? 1 : 0) - (a.hasSpanish ? 1 : 0));

    results.push({
      category,
      logo: DEFAULT_POSTER,
      events
    });
  }

  if (results.length === 0) {
    results.push({
      category: "⚽ Fútbol en Vivo",
      logo: DEFAULT_POSTER,
      events: []
    });
  }

  cacheData = results;
  cacheTime = Date.now();
  return results;
}

app.get("/", async (req, res) => {
  const categories = await getFootballCatalogs();
  res.json({
    ok: true,
    addon: "AK47 Fútbol en Vivo Pro",
    manifestUrl: `https://${req.get("host")}/manifest.json`,
    totalCatalogs: categories.length,
    catalogs: categories.map(c => ({ name: c.category, events: c.events.length }))
  });
});

// 1. Manifiesto
app.get("/manifest.json", async (req, res) => {
  try {
    const categories = await getFootballCatalogs();
    res.json({
      id: "org.ak47sports.futbol.addon",
      version: "2.0.0",
      name: "AK47 Fútbol en Vivo",
      logo: DEFAULT_POSTER,
      description: "Fútbol en vivo ordenado por ligas con múltiples opciones numeradas (ESPN, Disney+, Fox Sports, etc.), idioma y calidad.",
      resources: ["catalog", "meta", "stream"],
      types: ["tv"],
      catalogs: categories.map((c, idx) => ({
        type: "tv",
        id: `ak47_fut_${idx}`,
        name: c.category
      })),
      idPrefixes: ["ak47fut:"]
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 2. Catálogos organizados por liga
app.get("/catalog/tv/:id.json", async (req, res) => {
  try {
    const categories = await getFootballCatalogs();
    const idx = parseInt(req.params.id.replace("ak47_fut_", ""), 10) || 0;
    const selected = categories[idx] || { category: "Fútbol en Vivo", events: [] };

    const metas = selected.events.map((ev, evIdx) => ({
      id: `ak47fut:${idx}:${evIdx}`,
      type: "tv",
      name: ev.displayName,
      poster: ev.logo || DEFAULT_POSTER,
      background: ev.logo || DEFAULT_POSTER,
      posterShape: "landscape",
      releaseInfo: `${ev.options.length} ${ev.options.length === 1 ? "opción" : "opciones"} • EN VIVO`,
      genres: [selected.category],
      description: `🏆 Liga: ${selected.category}\n⚽ Partido: ${ev.title}\n📡 Señales disponibles: ${ev.options.length}\n\nToca para elegir entre las opciones numeradas.`
    }));

    res.json({ metas });
  } catch (e) {
    res.json({ metas: [] });
  }
});

// 3. Metadatos individuales
app.get("/meta/tv/:id.json", async (req, res) => {
  try {
    const categories = await getFootballCatalogs();
    const cleanId = decodeURIComponent(req.params.id);
    const [, catIdx, evIdx] = cleanId.split(":");
    const cat = categories[parseInt(catIdx, 10)];
    const ev = cat?.events?.[parseInt(evIdx, 10)];

    if (!ev) return res.json({ meta: null });

    res.json({
      meta: {
        id: cleanId,
        type: "tv",
        name: ev.displayName,
        poster: ev.logo || DEFAULT_POSTER,
        background: ev.logo || DEFAULT_POSTER,
        posterShape: "landscape",
        releaseInfo: `${ev.options.length} opciones disponibles`,
        genres: [cat.category],
        description: `🏆 Liga / Categoría: ${cat.category}\n⚽ Transmisión: ${ev.title}\n\nSelecciona cualquiera de las opciones numeradas abajo (Opción 1, Opción 2...) para ver el canal, idioma y calidad.`
      }
    });
  } catch (e) {
    res.json({ meta: null });
  }
});

// 4. Múltiples opciones numeradas con cadena, partido, liga, idioma y calidad
app.get("/stream/tv/:id.json", async (req, res) => {
  try {
    const categories = await getFootballCatalogs();
    const cleanId = decodeURIComponent(req.params.id);
    const [, catIdx, evIdx] = cleanId.split(":");
    const cat = categories[parseInt(catIdx, 10)];
    const ev = cat?.events?.[parseInt(evIdx, 10)];

    if (!ev) return res.json({ streams: [] });

    const streams = await Promise.all(
      ev.options.map(async (opt, idx) => {
        const optionNumber = idx + 1;
        const details = await probeStreamDetails(opt);

        const titleLines = [
          `📺 Cadena: ${opt.network}`,
          `⚽ Partido: ${ev.title}`,
          `🏆 Liga: ${cat.category}`,
          `🎙️ Idioma: ${details.lang}  |  🎞️ ${details.quality}`,
          `${details.alive ? "🟢 Señal en línea" : "🔴 Señal inestable"}`
        ].join("\n");

        const streamObj = {
          name: `Opción ${optionNumber}\n${opt.network}`,
          title: titleLines,
          url: opt.url
        };

        if (Object.keys(opt.headers || {}).length > 0) {
          streamObj.behaviorHints = {
            notWebReady: true,
            proxyHeaders: { request: opt.headers }
          };
        }

        return streamObj;
      })
    );

    res.json({ streams });
  } catch (e) {
    res.json({ streams: [] });
  }
});

app.listen(PORT, () => console.log(`AK47 Fútbol Addon v2.0 activo en puerto ${PORT}`));
