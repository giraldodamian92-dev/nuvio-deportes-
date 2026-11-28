const express = require("express");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

const KEY = Buffer.from("l9K5bT5xC1wP7pK1", "utf8");
const IV  = Buffer.from("k5K4nN7oU8hL6l19", "utf8");
const DEFAULT_POSTER = "https://sport-zfy.com/wp-content/uploads/2026/02/Live_events.png";

// Catálogos principales extraídos de AK47 Sports (apuntando a las listas M3U abiertas)
const CATALOG_SOURCES = [
  {
    name: "Live Events HD",
    logo: "https://sport-zfy.com/wp-content/uploads/2026/02/Live_events.png",
    api: "https://axsp.pages.dev/playlist.txt"
  },
  {
    name: "Live Events SD",
    logo: "https://sport-zfy.com/wp-content/uploads/2026/02/Live_events.png",
    api: "https://fawasp.pages.dev/playlist.txt"
  },
  {
    name: "FC Event (Fancode Live)",
    logo: "https://github.com/xmrt624/logo/blob/main/sports/fancode.png?raw=true",
    api: "https://raw.githubusercontent.com/drmlive/fancode-live-events/refs/heads/main/fancode.m3u"
  },
  {
    name: "SonyLiv Event",
    logo: "https://upload.wikimedia.org/wikipedia/commons/f/f7/SonyLIV_2020.png",
    api: "https://raw.githubusercontent.com/drmlive/sliv-live-events/refs/heads/main/sonyliv.m3u"
  },
  {
    name: "Willow Event (Cricket)",
    logo: "https://img.willow.tv/apps/wlw-nw-lgo.png",
    api: "https://github.com/sportlive18/Willow-Cricbuzz-Prime-Video-Sport-Live-Event-Auto-Updated-Playlist/raw/refs/heads/main/willow.m3u"
  },
  {
    name: "Sports 2 (Canales TV)",
    logo: "https://i.ibb.co/v0pdvyc/Spw.png",
    api: "https://raw.githubusercontent.com/siam3310/cdn-tv/refs/heads/main/siamcdnplaylist.m3u"
  },
  {
    name: "TOFFEE Sports",
    logo: "https://yt3.googleusercontent.com/q0CJuxOL2f7Duy3hiM3uKArC_Zvji24XVGNfcf2TMqXMxTW6RO3R3tqwH2XAxbcz5TG-d2p6=s900-c-k-c0x00ffffff-no-rj",
    api: "https://cdn-toffee-playlist.pages.dev/ott_navigator.m3u"
  },
  {
    name: "IPL Highlights",
    logo: "https://i.ibb.co/0jgh8mDn/1000382555.jpg",
    api: "https://cricketrtx.rtxcric.workers.dev"
  },
  {
    name: "USA Sports",
    logo: "https://blogger.googleusercontent.com/img/b/R29vZ2xl/AVvXsEinephOi6XwwTPten-IxRkepn4bF58WhYLt029q0uoS36EZ7a-EuJWME4BKlngbnMu9u3mwv2b5e4z8Zj218eZ4fG6bLGG-PrGAZo3SyqTqAj7hX5BETB8hyhVN47oiidjmPDdiJ0ILNBC-eSvvaQn77zvSxDjd3c8-3OgB0pdVyvcygkQVktfzmpERNA4/s1600/1000026345.png",
    api: "https://raw.githubusercontent.com/omarmourmiydghjd/main/refs/heads/main/usawe.m3u"
  }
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

async function getSportsData() {
  if (cacheData && Date.now() - cacheTime < 180000) {
    return cacheData;
  }

  const results = await Promise.all(
    CATALOG_SOURCES.map(async (cat) => {
      try {
        const plRes = await fetch(cat.api, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36"
          }
        });
        let m3uText = (await plRes.text()).trim();

        if (!m3uText.startsWith("#EXTM3U") && !m3uText.startsWith("[") && !m3uText.startsWith("{")) {
          try { m3uText = decryptAesCbc(m3uText); } catch (_) {}
        }

        const streams = parseM3U(m3uText, cat.name, cat.logo);
        return {
          category: cat.name,
          logo: cat.logo,
          streams
        };
      } catch (_) {
        return { category: cat.name, logo: cat.logo, streams: [] };
      }
    })
  );

  // Filtrar solo las categorías que devolvieron partidos/canales activos
  const nonEmpty = results.filter(r => r.streams.length > 0);
  cacheData = nonEmpty.length > 0 ? nonEmpty : results;
  cacheTime = Date.now();
  return cacheData;
}

app.get("/", async (req, res) => {
  const categories = await getSportsData();
  res.json({
    ok: true,
    addon: "AK47 Sports para Nuvio",
    manifestUrl: `https://${req.get("host")}/manifest.json`,
    totalCatalogs: categories.length,
    catalogs: categories.map(c => ({ name: c.category, items: c.streams.length }))
  });
});

app.get("/manifest.json", async (req, res) => {
  try {
    const categories = await getSportsData();
    res.json({
      id: "org.ak47sports.render.addon",
      version: "1.1.0",
      name: "AK47 Sports Live",
      logo: DEFAULT_POSTER,
      description: "Partidos en vivo, fútbol, críquet y canales deportivos con carátulas",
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
      description: `🔴 TRANSMISIÓN EN VIVO • ${selected.category}${s.subGroup && s.subGroup !== selected.category ? ` (${s.subGroup})` : ""}`
    }));

    res.json({ metas });
  } catch (e) {
    res.json({ metas: [] });
  }
});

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
