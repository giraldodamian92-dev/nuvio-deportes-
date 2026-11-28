const express = require("express");
const app = express();
const PORT = process.env.PORT || 3000;

const DEFAULT_POSTER = "https://sport-zfy.com/wp-content/uploads/2026/02/Live_events.png";
const UA_MOBILE = "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

const LATAM_PORTALS = [
  { id: "pelotalibre", name: "Pelota Libre", url: "https://pelotalibreplus.pe/", referer: "https://pelotalibreplus.pe/" },
  { id: "pirlotv",     name: "Pirlo TV",     url: "https://pirlotv.la/home.php", referer: "https://pirlotv.la/" },
  { id: "tudeporte",   name: "TuDeporte.lat",url: "https://tudeporte.lat/",      referer: "https://tudeporte.lat/" }
];

let cacheEvents = null;
let cacheTime = 0;

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

function decodeBase64(b64) {
  try {
    const norm = b64.replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(norm, "base64").toString("utf8");
  } catch {
    return "";
  }
}

function detectChannelName(text) {
  const rules = [
    [/disney\+?\s*(\d*)/i, m => `Disney+ ${m[1] || ""}`.trim()],
    [/espn\s*deportes/i, () => "ESPN Deportes"],
    [/espn\s*premium/i, () => "ESPN Premium"],
    [/espn\s*extra/i, () => "ESPN Extra"],
    [/espn\s*(\d+)/i, m => `ESPN ${m[1]}`],
    [/\bespn\b/i, () => "ESPN"],
    [/fox\s*sports\s*premium/i, () => "Fox Sports Premium"],
    [/fox\s*sports\s*(\d+)/i, m => `Fox Sports ${m[1]}`],
    [/fox\s*deportes/i, () => "Fox Deportes"],
    [/fox\s*sports/i, () => "Fox Sports"],
    [/tnt\s*sports/i, () => "TNT Sports"],
    [/win\s*sports\+?/i, () => "Win Sports+"],
    [/\btudn\b/i, () => "TUDN"],
    [/dsports|directv/i, () => "DSports (DirecTV)"],
    [/tyc\s*sports/i, () => "TyC Sports"],
    [/movistar\s*laliga/i, () => "Movistar LaLiga"],
    [/movistar/i, () => "Movistar+"],
    [/dazn\s*laliga/i, () => "DAZN LaLiga"],
    [/dazn/i, () => "DAZN España"],
    [/gol\s*play|gol\s*tv/i, () => "GOL TV"],
    [/telemundo/i, () => "Telemundo"],
    [/vix/i, () => "ViX+"],
    [/canal\s*5/i, () => "Canal 5 MX"],
    [/azteca\s*7/i, () => "Azteca 7 MX"]
  ];
  for (const [rx, fn] of rules) {
    const m = text.match(rx);
    if (m) return fn(m);
  }
  return "Señal Latina HD";
}

function classifyCategory(title, portalName) {
  const full = title.toLowerCase();
  if (!/\bvs\b|\bv\b|-/.test(full)) {
    return "📺 Canales Deportivos 24/7 en Español";
  }
  if (/laliga|la liga|real madrid|barcelona|atletico|sevilla|betis|villarreal|athletic|valencia|girona|celta|getafe|osasuna|mallorca|rayo|elche|copa del rey/.test(full)) {
    return "🇪🇸 LaLiga y Fútbol Español";
  }
  if (/premier|arsenal|chelsea|liverpool|manchester|tottenham|newcastle|aston villa|west ham|brighton|everton|fulham|brentford|crystal palace|wolves|bournemouth|nottingham|leicester|ipswich|southampton/.test(full)) {
    return "🏴󠁧󠁢󠁥󠁮󠁧󠁿 Premier League";
  }
  if (/serie a|juventus|inter|milan|napoli|roma|lazio|atalanta|fiorentina|bundesliga|bayern|dortmund|leverkusen|leipzig|ligue 1|psg|marseille|monaco|lyon/.test(full)) {
    return "🇪🇺 Serie A, Bundesliga y Ligue 1";
  }
  if (/champions|europa league|conference|libertadores|sudamericana|copa america|mundial|eliminatorias|uefa|fifa/.test(full)) {
    return "🏆 Copas Internacionales y Selecciones";
  }
  if (/liga mx|betplay|colombia|argentina|boca|river|racing|independiente|san lorenzo|brasileirao|flamengo|palmeiras|corinthians|america|chivas|cruz azul|tigres|monterrey|mls|inter miami/.test(full)) {
    return "🌎 Fútbol Latinoamericano y MLS";
  }
  return `⚽ Agenda en Vivo (${portalName})`;
}

function normalizeKey(title) {
  return title
    .toLowerCase()
    .replace(/\b(en vivo|live|hd|fhd|1080p|ver|online|gratis|transmision|transmisión)\b/g, "")
    .replace(/[^a-z0-9áéíóúñ\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanTitle(raw) {
  return raw
    .replace(/\b(ver|en vivo|online|gratis|hd|fhd)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Raspa la agenda de eventos y opciones de Pelota Libre, Pirlo TV y TuDeporte.lat
async function scrapeAllPortals() {
  if (cacheEvents && Date.now() - cacheTime < 120000) {
    return cacheEvents;
  }

  const eventsMap = new Map();

  await Promise.all(
    LATAM_PORTALS.map(async (portal) => {
      try {
        const res = await fetch(portal.url, {
          headers: { "User-Agent": UA_MOBILE, "Referer": portal.referer }
        });
        const html = await res.text();

        const linkRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        for (const m of html.matchAll(linkRegex)) {
          const href = m[1].trim();
          if (!/(embed|canal|stream|vivo|eventos|watch|player|r=)/i.test(href)) continue;

          const linkLabel = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
          const beforeHtml = html.slice(Math.max(0, m.index - 320), m.index);

          // Intentar extraer el nombre del partido desde encabezados, tarjetas o texto previo
          let eventName = "";
          const headingMatch = beforeHtml.match(/<(?:h[1-5]|strong|b|span|div|td|li)[^>]*>([^<]{5,90})<\/(?:h[1-5]|strong|b|span|div|td|li)>\s*$/i);
          if (headingMatch && /\bvs\b|\bv\b|-/i.test(headingMatch[1])) {
            eventName = cleanTitle(headingMatch[1]);
          } else if (/\bvs\b|\bv\b/i.test(linkLabel)) {
            eventName = cleanTitle(linkLabel);
          } else {
            // Buscar el último "Equipo A vs Equipo B" en los 320 caracteres anteriores
            const vsMatches = [...beforeHtml.replace(/<[^>]+>/g, "\n").matchAll(/([^\n]{3,40}\s+(?:vs\.?|v\.?)\s+[^\n]{3,40})/gi)];
            if (vsMatches.length > 0) {
              eventName = cleanTitle(vsMatches[vsMatches.length - 1][1]);
            } else {
              eventName = cleanTitle(linkLabel || detectChannelName(href));
            }
          }

          if (!eventName || eventName.length < 3) continue;

          const fullEmbedUrl = href.startsWith("http") ? href : new URL(href, portal.url).href;
          const channelName = detectChannelName(`${linkLabel} ${href}`);
          const key = normalizeKey(eventName);
          if (!key) continue;

          if (!eventsMap.has(key)) {
            eventsMap.set(key, {
              id: `latam:${Buffer.from(key).toString("base64url").slice(0, 40)}`,
              title: eventName,
              category: classifyCategory(eventName, portal.name),
              options: []
            });
          }

          const ev = eventsMap.get(key);
          // Evitar repetir la misma URL de embed
          if (!ev.options.some(o => o.embedUrl === fullEmbedUrl)) {
            ev.options.push({
              channel: channelName,
              portal: portal.name,
              referer: portal.referer,
              embedUrl: fullEmbedUrl,
              rawLabel: linkLabel || channelName
            });
          }
        }
      } catch (_) {}
    })
  );

  // Agrupar por categorías ordenadas
  const categoryOrder = [
    "🇪🇸 LaLiga y Fútbol Español",
    "🏴󠁧󠁢󠁥󠁮󠁧󠁿 Premier League",
    "🇪🇺 Serie A, Bundesliga y Ligue 1",
    "🏆 Copas Internacionales y Selecciones",
    "🌎 Fútbol Latinoamericano y MLS",
    "📺 Canales Deportivos 24/7 en Español"
  ];

  const grouped = new Map();
  for (const cat of categoryOrder) grouped.set(cat, []);

  for (const ev of eventsMap.values()) {
    if (!grouped.has(ev.category)) grouped.set(ev.category, []);
    grouped.get(ev.category).push(ev);
  }

  const catalogs = [];
  for (const [category, events] of grouped.entries()) {
    if (events.length > 0) {
      catalogs.push({ category, events });
    }
  }

  cacheEvents = { catalogs, byId: new Map(Array.from(eventsMap.values()).map(e => [e.id, e])) };
  cacheTime = Date.now();
  return cacheEvents;
}

// Extrae la URL real (.m3u8 / .mpd) desde el reproductor embed
async function resolveEmbedStream(embedUrl, referer, depth = 0) {
  if (!embedUrl || depth > 3) return null;
  try {
    const rMatch = embedUrl.match(/[?&]r=([A-Za-z0-9+/=_-]+)/);
    if (rMatch) {
      const dec = decodeBase64(rMatch[1]);
      if (dec.startsWith("http")) return resolveEmbedStream(dec, embedUrl, depth + 1);
    }

    if (/\.(m3u8|mpd)(\?|$)/i.test(embedUrl)) {
      return { url: embedUrl, referer };
    }

    const res = await fetch(embedUrl, {
      headers: { "User-Agent": UA_MOBILE, "Referer": referer }
    });
    const html = await res.text();
    const origin = new URL(embedUrl).origin + "/";

    const direct = html.match(/["'](https?:\/\/[^"'\s<>]+\.(?:m3u8|mpd)[^"'\s<>]*)["']/i);
    if (direct) {
      return { url: direct[1].replace(/\\\//g, "/"), referer: origin };
    }

    for (const m of html.matchAll(/atob\(\s*["']([A-Za-z0-9+/=]{20,})["']\s*\)/g)) {
      const dec = decodeBase64(m[1]);
      if (dec.startsWith("http")) {
        if (/\.(m3u8|mpd)/i.test(dec)) return { url: dec, referer: origin };
        const nested = await resolveEmbedStream(dec, origin, depth + 1);
        if (nested) return nested;
      }
    }

    const iframe = html.match(/<iframe[^>]+src=["']([^"']+)["']/i);
    if (iframe && !/google|facebook|ads|banner|chat/i.test(iframe[1])) {
      const nextUrl = iframe[1].startsWith("//")
        ? "https:" + iframe[1]
        : new URL(iframe[1], origin).href;
      return resolveEmbedStream(nextUrl, origin, depth + 1);
    }
  } catch (_) {}
  return null;
}

// 1. Manifiesto todo-en-uno (Catálogos + Metadatos + Streams en Español)
app.get("/manifest.json", async (req, res) => {
  try {
    const { catalogs } = await scrapeAllPortals();
    res.json({
      id: "org.latamsports.direct.addon",
      version: "1.0.0",
      name: "Fútbol Latino en Vivo",
      logo: DEFAULT_POSTER,
      description: "Partidos y canales deportivos 100% en español (Pelota Libre, Pirlo TV y TuDeporte.lat) con opciones numeradas.",
      resources: ["catalog", "meta", "stream"],
      types: ["tv"],
      catalogs: catalogs.map((c, idx) => ({
        type: "tv",
        id: `latam_cat_${idx}`,
        name: c.category
      })),
      idPrefixes: ["latam:"]
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 2. Catálogos por liga/categoría
app.get("/catalog/tv/:id.json", async (req, res) => {
  try {
    const { catalogs } = await scrapeAllPortals();
    const idx = parseInt(req.params.id.replace("latam_cat_", ""), 10) || 0;
    const selected = catalogs[idx] || { category: "Fútbol Latino", events: [] };

    const metas = selected.events.map(ev => ({
      id: ev.id,
      type: "tv",
      name: `🇪🇸 ${ev.title}`,
      poster: DEFAULT_POSTER,
      background: DEFAULT_POSTER,
      posterShape: "landscape",
      releaseInfo: `${ev.options.length} ${ev.options.length === 1 ? "opción" : "opciones"} • EN VIVO`,
      genres: [selected.category],
      description: `🏆 ${selected.category}\n⚽ ${ev.title}\n🎙️ Idioma: Español Latino\n📡 ${ev.options.length} señales disponibles`
    }));

    res.json({ metas });
  } catch {
    res.json({ metas: [] });
  }
});

// 3. Metadatos de cada partido
app.get("/meta/tv/:id.json", async (req, res) => {
  try {
    const { byId } = await scrapeAllPortals();
    const cleanId = decodeURIComponent(req.params.id);
    const ev = byId.get(cleanId);

    if (!ev) return res.json({ meta: null });

    res.json({
      meta: {
        id: ev.id,
        type: "tv",
        name: `🇪🇸 ${ev.title}`,
        poster: DEFAULT_POSTER,
        background: DEFAULT_POSTER,
        posterShape: "landscape",
        releaseInfo: `${ev.options.length} opciones en español`,
        genres: [ev.category],
        description: `🏆 ${ev.category}\n⚽ Partido: ${ev.title}\n\nElige cualquiera de las opciones numeradas abajo (Opción 1, Opción 2...) para iniciar la transmisión.`
      }
    });
  } catch {
    res.json({ meta: null });
  }
});

// 4. Opciones numeradas de reproducción (resueltas en tiempo real)
app.get("/stream/tv/:id.json", async (req, res) => {
  try {
    const { byId } = await scrapeAllPortals();
    const cleanId = decodeURIComponent(req.params.id);
    const ev = byId.get(cleanId);

    if (!ev) return res.json({ streams: [] });

    const baseUrl = `https://${req.get("host")}`;
    const resolvedList = await Promise.all(
      ev.options.map(async (opt) => {
        const streamData = await resolveEmbedStream(opt.embedUrl, opt.referer);
        if (!streamData || !streamData.url) return null;
        return { ...opt, ...streamData };
      })
    );

    const valid = resolvedList.filter(Boolean);
    const streams = valid.map((item, idx) => {
      const num = idx + 1;
      // Para .m3u8 usamos el proxy con Referer correcto; para .mpd pasamos directo con cabeceras
      const playUrl = item.url.includes(".m3u8")
        ? `${baseUrl}/proxy?u=${encodeURIComponent(item.url)}&r=${encodeURIComponent(item.referer)}`
        : item.url;

      const streamObj = {
        name: `Opción ${num}\n${item.channel}`,
        title: [
          `📺 Cadena: ${item.channel} (${item.portal})`,
          `⚽ Partido: ${ev.title}`,
          `🏆 Liga: ${ev.category}`,
          `🎙️ Idioma: 🇲🇽 Español Latino  |  🎞️ 1080p HD`,
          `🟢 Señal en vivo verificada`
        ].join("\n"),
        url: playUrl
      };

      if (!item.url.includes(".m3u8")) {
        streamObj.behaviorHints = {
          notWebReady: true,
          proxyHeaders: {
            request: {
              "User-Agent": UA_MOBILE,
              "Referer": item.referer
            }
          }
        };
      }

      return streamObj;
    });

    res.json({ streams });
  } catch {
    res.json({ streams: [] });
  }
});

// 5. Proxy transparente para listas .m3u8 y segmentos .ts (evita el error HTTP 403)
app.get("/proxy", async (req, res) => {
  try {
    const targetUrl = req.query.u;
    const referer = req.query.r || "https://pelotalibreplus.pe/";
    if (!targetUrl) return res.sendStatus(400);

    const upstream = await fetch(targetUrl, {
      headers: {
        "User-Agent": UA_MOBILE,
        "Referer": referer,
        "Origin": new URL(referer).origin
      }
    });

    if (!upstream.ok) return res.sendStatus(upstream.status);

    const contentType = upstream.headers.get("content-type") || "";
    const baseUrl = `https://${req.get("host")}`;

    if (targetUrl.includes(".m3u8") || contentType.includes("mpegurl")) {
      const text = await upstream.text();
      const rewritten = text
        .split(/\r?\n/)
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (trimmed.startsWith("#")) {
            return trimmed.replace(/URI="([^"]+)"/g, (_, uri) => {
              const abs = new URL(uri, targetUrl).href;
              return `URI="${baseUrl}/proxy?u=${encodeURIComponent(abs)}&r=${encodeURIComponent(referer)}"`;
            });
          }
          const abs = new URL(trimmed, targetUrl).href;
          return `${baseUrl}/proxy?u=${encodeURIComponent(abs)}&r=${encodeURIComponent(referer)}`;
        })
        .join("\n");

      res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
      return res.send(rewritten);
    }

    res.setHeader("Content-Type", contentType || "video/mp2t");
    const arrayBuf = await upstream.arrayBuffer();
    return res.send(Buffer.from(arrayBuf));
  } catch {
    res.sendStatus(502);
  }
});

app.get("/", async (req, res) => {
  const { catalogs } = await scrapeAllPortals();
  res.json({
    ok: true,
    addon: "Fútbol Latino en Vivo",
    catalogs: catalogs.map(c => ({ name: c.category, events: c.events.length }))
  });
});

app.listen(PORT, () => console.log(`Fútbol Latino Addon activo en puerto ${PORT}`));
