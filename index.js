const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

const KEY = Buffer.from("l9K5bT5xC1wP7pK1", "utf8");
const IV  = Buffer.from("k5K4nN7oU8hL6l19", "utf8");
const SPORTS_URL = "https://hellobaba.site/sports.txt";
const DEFAULT_POSTER = "https://sport-zfy.com/wp-content/uploads/2026/02/events.png";

// Caché en memoria de 3 minutos para que los catálogos carguen al instante
let cacheData = null;
let cacheTime = 0;

// CORS abierto para que Nuvio pueda leer el complemento sin restricciones
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

function decryptAesCbc(base64Str) {
  const decipher = crypto.createDecipheriv("aes-128-cbc", KEY, IV);
  let decrypted = decipher.update(base64Str.trim(), "base64", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

function parseM3U(m3uContent, groupName, fallbackLogo) {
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
        name: nameMatch ? nameMatch[1].trim() : "Transmisión en vivo",
        logo: (logoMatch && logoMatch[1]) ? logoMatch[1].trim() : (fallbackLogo || DEFAULT_POSTER),
        subGroup: (groupTitleMatch && groupTitleMatch[1]) ? groupTitleMatch[1].trim() : groupName,
        headers: {}
      };
    } else if (line.startsWith("#EXTVLCOPT:") && current) {
      const opt = line.replace("#EXTVLCOPT:", "").trim();
      if (opt.startsWith("http-user-agent=")) {
        current.headers["User-Agent"] = opt.replace("http-user-agent=", "");
      } else if (opt.startsWith("http-referrer=")) {
        current.headers["Referer"] = opt.replace("http-referrer=", "");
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
      if (current.url) {
        list.push(current);
      }
      current = null;
    }
  }
  return list;
}

async function getSportsData() {
  if (cacheData && Date.now() - cacheTime < 180000) {
    return cacheData;
  }

  const res = await fetch(SPORTS_URL, {
    headers: {
      "User-Agent": "Dalvik/2.1.0 (Linux; U; Android 13; SM-G991B Build/TP1A.220624.014)",
      "Accept": "*/*"
    }
  });
  const encryptedText = await res.text();
  const rawJson = JSON.parse(decryptAesCbc(encryptedText));
  const list = Array.isArray(rawJson) ? rawJson : (rawJson.data || rawJson.categories || Object.values(rawJson));

  const results = [];
  for (const item of list) {
    const cat = item.cat || item;
    if (!cat || String(cat.visible) === "false" || !cat.api) continue;

    try {
      const plRes = await fetch(cat.api, {
        headers: {
          "User-Agent": "Dalvik/2.1.0 (Linux; U; Android 13; SM-G991B Build/TP1A.220624.014)"
        }
      });
      let m3uText = (await plRes.text()).trim();

      if (!m3uText.startsWith("#EXTM3U") && !m3uText.startsWith("[") && !m3uText.startsWith("{")) {
        try {
          m3uText = decryptAesCbc(m3uText);
        } catch (_) {}
      }

      const catLogo = cat.logo || DEFAULT_POSTER;
      const streams = parseM3U(m3uText, cat.name || "Deportes", catLogo);

      results.push({
        category: cat.name || "Deportes",
        logo: catLogo,
        streams
      });
    } catch (_) {}
  }

  if (results.length === 0) {
    results.push({
      category: "Live Events HD",
      logo: DEFAULT_POSTER,
      streams: []
    });
  }

  cacheData = results;
  cacheTime = Date.now();
  return results;
}

// Ruta raíz de estado (útil para comprobar que Render está activo)
app.get("/", async (req, res) => {
  const categories = await getSportsData();
  res.json({
    ok: true,
    addon: "AK47 Sports para Nuvio",
    manifestUrl: `${req.protocol}://${req.get("host")}/manifest.json`,
    totalCatalogs: categories.length,
    catalogs: categories.map(c => ({ name: c.category, items: c.streams.length }))
  });
});

// 1. Manifiesto oficial para Nuvio -> /manifest.json
app.get("/manifest.json", async (req, res) => {
  try {
    const categories = await getSportsData();
    res.json({
      id: "org.ak47sports.render.addon",
      version: "1.0.0",
      name: "AK47 Sports Live",
      logo: DEFAULT_POSTER,
      description: "Partidos en vivo, fútbol y canales deportivos de AK47 Sports",
      resources: ["catalog", "stream"],
      types: ["tv"],
      catalogs: categories.map((c, idx) => ({
        type: "tv",
        id: `ak47_cat_${idx}`,
        name: c.category
      })),
      idPrefixes: ["ak47:"]
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 2. Catálogo con carátulas, estado EN VIVO y descripción -> /catalog/tv/ak47_cat_0.json
app.get("/catalog/tv/:id.json", async (req, res) => {
  try {
    const categories = await getSportsData();
    const idx = parseInt(req.params.id.replace("ak47_cat_", ""), 10) || 0;
    const selected = categories[idx] || { category: "Deportes", logo: DEFAULT_POSTER, streams: [] };

    const metas = selected.streams.map((s, sIdx) => ({
      id: `ak47:${idx}:${sIdx}`,
      type: "tv",
      name: s.name,
      poster: s.logo || selected.logo,
      background: s.logo || selected.logo,
      posterShape: "landscape",
      releaseInfo: "🔴 EN VIVO",
      genres: [selected.category, s.subGroup].filter(Boolean),
      description: `🔴 TRANSMISIÓN EN VIVO • Categoría: ${selected.category}${s.subGroup && s.subGroup !== selected.category ? ` (${s.subGroup})` : ""}`
    }));

    res.json({ metas });
  } catch (e) {
    res.json({ metas: [] });
  }
});

// 3. Reproducción del enlace del partido/canal -> /stream/tv/ak47:0:1.json
app.get("/stream/tv/:id.json", async (req, res) => {
  try {
    const categories = await getSportsData();
    const cleanId = decodeURIComponent(req.params.id);
    const [, catIdx, streamIdx] = cleanId.split(":");
    const ch = categories[parseInt(catIdx, 10)]?.streams?.[parseInt(streamIdx, 10)];

    if (!ch) return res.json({ streams: [] });

    const streamObj = {
      name: "AK47 Live HD",
      title: `🔴 ${ch.name}`,
      url: ch.url
    };

    if (Object.keys(ch.headers || {}).length > 0) {
      streamObj.behaviorHints = {
        notWebReady: true,
        proxyHeaders: { request: ch.headers }
      };
    }

    res.json({ streams: [streamObj] });
  } catch (e) {
    res.json({ streams: [] });
  }
});

app.listen(PORT, () => console.log(`AK47 Sports Addon activo en puerto ${PORT}`));
