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

function normalizeEventKey(rawName) {
  return rawName
    .replace(/^(🇪🇸|🇺🇸|🇬🇧|🇧🇷|🔴|⚽|📺)\s*/g, "")
    .replace(/[\[\(].*?[\]\)]/g, "")
    .replace(/\b(fhd|hd|sd|4k|uhd|1080p|720p|en vivo|live|ch\s*\d+|opcion\s*\d+|opción\s*\d+|server\s*\d+|servidor\s*\d+|espn\d*|fox\s*sports\d*|tnt\s*sports|tudn|dsports|win\s*sports\+?)\b/gi, "")
    .replace(/\s+[-|:]\s+.*$/, "")
    .replace(/[^a-z0-9áéíóúñ\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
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
  if (isSpanish(full) && !/\bvs\b|\bv\b/.test(full)) return "📺 Canales de Fútbol en Español";
  if (/laliga|la liga|real madrid|barcelona|atletico|sevilla|betis|villarreal|athletic|valencia|girona|espanyol|celta|getafe|osasuna|mallorca|rayo|alaves|las palmas|leganes|valladolid|copa del rey|malaga/.test(full)) return "🇪🇸 LaLiga y Fútbol Español";
  if (/premier|efl|championship|arsenal|chelsea|liverpool|manchester|tottenham|newcastle|aston villa|west ham|brighton|everton|fulham|brentford|crystal palace|wolves|bournemouth|nottingham|leicester|ipswich|southampton|rangers|celtic|premiership|motherwell|hibernian/.test(full)) return "🏴󠁧󠁢󠁥󠁮󠁧󠁿 Premier League y Fútbol Británico";
  if (/serie a|juventus|inter|milan|napoli|roma|lazio|atalanta|fiorentina|bologna|torino|bundesliga|bayern|dortmund|leverkusen|leipzig|stuttgart|frankfurt|ligue 1|psg|paris|marseille|monaco|lyon|lille|angers|lens/.test(full)) return "🇪🇺 Serie A, Bundesliga y Ligue 1";
  if (/champions|europa league|conference|libertadores|sudamericana|copa america|mundial|world cup|eliminatorias|uefa|fifa|caf|afc/.test(full)) return "🏆 Copas Internacionales y Selecciones";
  if (/liga mx|betplay|colombia|argentina|boca|river|racing|independiente|san lorenzo|brasileirao|flamengo|palmeiras|corinthians|sao paulo|america|chivas|cruz azul|tigres|monterrey|mls|inter miami/.test(full)) return "🌎 Fútbol Latinoamericano y MLS";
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
        subGroup: (groupTitleMatch && groupTitleMatch[1]) ? groupTitleMatch[1].trim() : ""
      };
    } else if (!line.startsWith("#") && current) {
      if (line.startsWith("http")) list.push(current);
      current = null;
    }
  }
  return list;
}

async function getFootballCatalogs() {
  if (cacheData && Date.now() - cacheTime < 180000) return cacheData;

  const allRawItems = [];
  await Promise.all(
    RAW_SOURCES.map(async (url) => {
      try {
        const plRes = await fetch(url, {
          headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36" }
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

  const groupedByLeague = new Map();
  for (const title of leagueOrder) groupedByLeague.set(title, new Map());

  for (const item of allRawItems) {
    if (!isFootballOnly(item.name, item.subGroup)) continue;
    const league = classifyLeague(item.name, item.subGroup);
    const eventKey = normalizeEventKey(item.name);
    if (!eventKey) continue;

    const leagueMap = groupedByLeague.get(league);
    if (!leagueMap.has(eventKey)) {
      leagueMap.set(eventKey, {
        title: cleanDisplayTitle(item.name),
        logo: item.logo || DEFAULT_POSTER,
        league,
        hasSpanish: isSpanish(`${item.name} ${item.subGroup}`)
      });
    }
  }

  const results = [];
  for (const [category, eventsMap] of groupedByLeague.entries()) {
    const events = Array.from(eventsMap.values());
    if (events.length === 0) continue;
    events.sort((a, b) => (b.hasSpanish ? 1 : 0) - (a.hasSpanish ? 1 : 0));
    results.push({ category, events });
  }

  cacheData = results;
  cacheTime = Date.now();
  return results;
}

// Solo expone catalog y meta (la reproducción la resuelve el Plugin local)
app.get("/manifest.json", async (req, res) => {
  const categories = await getFootballCatalogs();
  res.json({
    id: "org.ak47sports.futbol.meta",
    version: "3.0.0",
    name: "AK47 Fútbol (Catálogos)",
    logo: DEFAULT_POSTER,
    description: "Catálogos y metadatos de fútbol en vivo por liga para conectar con tu Plugin local.",
    resources: ["catalog", "meta"],
    types: ["tv"],
    catalogs: categories.map((c, idx) => ({
      type: "tv",
      id: `ak47_fut_${idx}`,
      name: c.category
    })),
    idPrefixes: ["ak47meta:"]
  });
});

app.get("/catalog/tv/:id.json", async (req, res) => {
  const categories = await getFootballCatalogs();
  const idx = parseInt(req.params.id.replace("ak47_fut_", ""), 10) || 0;
  const selected = categories[idx] || { category: "Fútbol en Vivo", events: [] };

  const metas = selected.events.map(ev => ({
    id: `ak47meta:${encodeURIComponent(ev.title)}`,
    type: "tv",
    name: ev.title,
    poster: ev.logo || DEFAULT_POSTER,
    background: ev.logo || DEFAULT_POSTER,
    posterShape: "landscape",
    releaseInfo: "🔴 EN VIVO",
    genres: [selected.category],
    description: `🏆 Liga: ${selected.category}\n⚽ Encuentro: ${ev.title}`
  }));

  res.json({ metas });
});

app.get("/meta/tv/:id.json", async (req, res) => {
  const cleanId = decodeURIComponent(req.params.id);
  const title = cleanId.replace(/^ak47meta:/, "");

  res.json({
    meta: {
      id: cleanId,
      type: "tv",
      name: title,
      poster: DEFAULT_POSTER,
      background: DEFAULT_POSTER,
      posterShape: "landscape",
      releaseInfo: "🔴 EN VIVO",
      description: `⚽ Transmisión en directo: ${title}\n\nElige una de las opciones detectadas por tu Plugin local abajo.`
    }
  });
});

app.get("/", (req, res) => res.json({ ok: true, mode: "catalog+meta only" }));

app.listen(PORT, () => console.log(`AK47 Metadata Addon activo en puerto ${PORT}`));
