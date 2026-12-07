// lib/resolveTracks.ts
var spotifyToken = null;
var STATUS_TAG_RE = /\s*[\(\[]\s*(?:unr|unreleased|promo|dubplate|white\s*label|free\s*(?:dl|download)|out\s+(?:now|soon)|forthcoming[^)\]]*|id)\s*[\)\]]/gi;
var TRAILING_UNR_RE = /\s+(?:unr|unreleased)\s*$/i;
var STOP_WORDS = /* @__PURE__ */ new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "with",
  "by",
  "from",
  "is",
  "it",
  "ft",
  "feat",
  "featuring",
  "vs",
  "x",
  "pres"
]);
var BENIGN_YT_WORDS = /* @__PURE__ */ new Set([
  "official",
  "audio",
  "video",
  "clip",
  "hq",
  "hd",
  "4k",
  "8k",
  "visualizer",
  "original",
  "mix",
  "lyric",
  "lyrics",
  "topic",
  "full",
  "track",
  "music",
  "version",
  "remaster",
  "remastered",
  "mv"
]);
function cleanForSearch(text) {
  return text.replace(STATUS_TAG_RE, "").replace(TRAILING_UNR_RE, "").replace(/\s+/g, " ").trim();
}
function normalize(value) {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function tokenize(normalized) {
  return normalized ? normalized.split(" ").filter(Boolean) : [];
}
function distinctiveTokens(normalized) {
  const tokens = tokenize(normalized);
  const filtered = tokens.filter((t) => !STOP_WORDS.has(t));
  return filtered.length > 0 ? filtered : tokens;
}
function hasWholePhrase(haystackNorm, needleNorm) {
  return needleNorm.length > 0 && ` ${haystackNorm} `.includes(` ${needleNorm} `);
}
function tokenCoverage(wantedTokens, candTokenSet) {
  if (wantedTokens.length === 0) return 0;
  let hits = 0;
  for (const token of wantedTokens) {
    if (candTokenSet.has(token)) hits += 1;
  }
  return hits / wantedTokens.length;
}
async function lookupItunes(track) {
  const cleanArtist = cleanForSearch(track.artist ?? "");
  const cleanTitle = cleanForSearch(track.title) || cleanForSearch(track.query);
  const searchTerm = `${cleanArtist} ${cleanTitle}`.trim();
  if (!searchTerm) return null;
  const url = new URL("https://itunes.apple.com/search");
  url.searchParams.set("term", searchTerm);
  url.searchParams.set("media", "music");
  url.searchParams.set("entity", "song");
  url.searchParams.set("limit", "8");
  const wantedArtistNorm = normalize(cleanArtist);
  const wantedTitleNorm = normalize(cleanTitle);
  const artistTokens = distinctiveTokens(wantedArtistNorm);
  const titleTokens = distinctiveTokens(wantedTitleNorm);
  try {
    const response = await fetch(url.toString());
    if (!response.ok) return null;
    const data = await response.json();
    const results = data.results ?? [];
    if (results.length === 0) return null;
    let best = null;
    let bestScore = -1;
    for (const song of results) {
      const candArtistNorm = normalize(song.artistName ?? "");
      const candTitleNorm = normalize(song.trackName ?? "");
      const candArtistSet = new Set(tokenize(candArtistNorm));
      const candTitleSet = new Set(tokenize(candTitleNorm));
      if (artistTokens.length > 0) {
        const artistCov = tokenCoverage(artistTokens, candArtistSet);
        const titleCov = tokenCoverage(titleTokens, candTitleSet);
        const artistHits = Math.round(artistCov * artistTokens.length);
        const titleHits = Math.round(titleCov * titleTokens.length);
        if (artistCov < 0.5 || titleCov < 0.6 || artistHits < 1 || titleHits < 1) {
          continue;
        }
        const score = artistCov * 5 + titleCov * 5 + (hasWholePhrase(candArtistNorm, wantedArtistNorm) ? 2 : 0) + (hasWholePhrase(candTitleNorm, wantedTitleNorm) ? 2 : 0);
        if (score > bestScore) {
          best = song;
          bestScore = score;
        }
      } else {
        if (titleTokens.length === 0) continue;
        const combinedSet = new Set(tokenize(`${candArtistNorm} ${candTitleNorm}`.trim()));
        const combinedCov = tokenCoverage(titleTokens, combinedSet);
        if (combinedCov < 0.8) continue;
        const score = combinedCov * 8 + (hasWholePhrase(`${candArtistNorm} ${candTitleNorm}`.trim(), wantedTitleNorm) ? 2 : 0);
        if (score > bestScore) {
          best = song;
          bestScore = score;
        }
      }
    }
    return best;
  } catch {
    return null;
  }
}
function evaluateYoutubeHit(wantedArtist, wantedTitle, hit) {
  const wantedArtistNorm = normalize(cleanForSearch(wantedArtist));
  const wantedTitleNorm = normalize(cleanForSearch(wantedTitle));
  const artistTokens = distinctiveTokens(wantedArtistNorm);
  const titleTokens = distinctiveTokens(wantedTitleNorm);
  const candTitleNorm = normalize(hit.title);
  const candAuthorNorm = normalize(hit.author);
  const candCombinedNorm = `${candTitleNorm} ${candAuthorNorm}`.trim();
  const candTitleSet = new Set(tokenize(candTitleNorm));
  const candAuthorSet = new Set(tokenize(candAuthorNorm));
  const candCombinedSet = new Set(tokenize(candCombinedNorm));
  let score = 0;
  let titlePhrase = false;
  let titleCov = 0;
  let artistPhrase = false;
  let artistCov = 0;
  let firstArtistMatched = false;
  let combinedCov = 0;
  if (artistTokens.length > 0) {
    const titleExact = candTitleNorm === wantedTitleNorm;
    titlePhrase = hasWholePhrase(candTitleNorm, wantedTitleNorm);
    titleCov = tokenCoverage(titleTokens, candTitleSet);
    artistPhrase = hasWholePhrase(candTitleNorm, wantedArtistNorm) || hasWholePhrase(candAuthorNorm, wantedArtistNorm);
    artistCov = tokenCoverage(artistTokens, candCombinedSet);
    firstArtistMatched = candCombinedSet.has(artistTokens[0]);
    const titleScore = titleExact ? 8 : titlePhrase ? 6 : titleCov * 5;
    const artistScore = artistPhrase ? 6 : artistCov * 5;
    score += titleScore + artistScore;
    if (tokenCoverage(artistTokens, candAuthorSet) >= 0.5) {
      score += 1;
    }
  } else {
    const titleExact = candTitleNorm === wantedTitleNorm;
    titlePhrase = hasWholePhrase(candTitleNorm, wantedTitleNorm);
    titleCov = tokenCoverage(titleTokens, candTitleSet);
    combinedCov = tokenCoverage(titleTokens, candCombinedSet);
    score += titleExact ? 12 : titlePhrase ? 10 : Math.max(titleCov, combinedCov) * 9;
  }
  const candDist = distinctiveTokens(candTitleNorm).filter((t) => !BENIGN_YT_WORDS.has(t));
  const wantedAll = /* @__PURE__ */ new Set([...artistTokens, ...titleTokens]);
  if (candDist.length >= 6) {
    const precision = candDist.filter((t) => wantedAll.has(t)).length / candDist.length;
    if (precision < 0.35) {
      score -= 3;
    }
  }
  if (/\b(official|original|audio|full track)\b/i.test(hit.title) || / - topic$/i.test(hit.author)) {
    score += 0.75;
  }
  const badTypeMatches = hit.title.match(
    /\b(live|reaction|nightcore|sped up|slowed|mashup|cover|karaoke|tutorial|review)\b/gi
  );
  if (badTypeMatches) {
    const hasUnwantedType = badTypeMatches.some(
      (kw) => !hasWholePhrase(wantedTitleNorm, normalize(kw))
    );
    if (hasUnwantedType) score -= 2.5;
  }
  if (/\b(mix|dj set|full set|full album|podcast|episode)\b/i.test(hit.title) && !/\b(mix|set|album|podcast)\b/i.test(wantedTitleNorm)) {
    score -= 2.5;
  }
  let isLongSetPenalty = false;
  if (hit.durationSeconds !== null) {
    if (hit.durationSeconds > 1500 && !/\b(mix|set|album|live|session)\b/i.test(wantedTitleNorm)) {
      score -= 3;
      isLongSetPenalty = true;
    }
    if (hit.durationSeconds < 45) {
      score -= 2;
    }
  }
  let confidence = "low";
  if (artistTokens.length > 0) {
    if ((artistPhrase || artistCov >= 0.75) && (titlePhrase || titleCov >= 0.8) && score >= 8.5 && !isLongSetPenalty) {
      confidence = "high";
    } else if (artistCov >= 0.5 && titleCov >= 0.6 && score >= 5.5 && !(!firstArtistMatched && titleTokens.length <= 1 && !titlePhrase) || titleCov >= 0.9 && titleTokens.length >= 3 && score >= 5) {
      confidence = "medium";
    }
  } else {
    if (combinedCov >= 0.85 && score >= 8.5 && !isLongSetPenalty && (titleTokens.length < 2 || combinedCov * titleTokens.length >= 2)) {
      confidence = "high";
    } else if (combinedCov >= 0.6 && score >= 5) {
      confidence = "medium";
    }
  }
  return { score, confidence };
}
async function searchYoutube(yt, searchArtist, searchTitle) {
  const query = cleanForSearch(`${searchArtist} ${searchTitle}`.trim());
  if (!query) {
    return { url: null, title: null, confidence: "none", options: [] };
  }
  const search = await yt.search(query);
  const results = search.results ?? [];
  const hits = [];
  const seenIds = /* @__PURE__ */ new Set();
  for (const item of results) {
    const row = item;
    if (row.type !== "Video") continue;
    if (row.is_live) continue;
    const id = row.id ?? row.video_id;
    if (!id || seenIds.has(id)) continue;
    const title = typeof row.title === "string" ? row.title : row.title?.toString?.() ?? "";
    if (!title) continue;
    seenIds.add(id);
    hits.push({
      id,
      title,
      author: row.author?.name ?? "",
      duration: row.duration?.text ?? null,
      durationSeconds: typeof row.duration?.seconds === "number" ? row.duration.seconds : null
    });
    if (hits.length >= 10) break;
  }
  if (hits.length === 0) {
    return { url: null, title: null, confidence: "none", options: [] };
  }
  const scored = hits.map((hit) => {
    const { score, confidence } = evaluateYoutubeHit(searchArtist, searchTitle, hit);
    return { hit, score, confidence };
  }).sort((a, b) => b.score - a.score);
  const options = scored.slice(0, 5).map(({ hit, confidence }) => ({
    url: `https://www.youtube.com/watch?v=${hit.id}`,
    title: hit.title,
    author: hit.author,
    duration: hit.duration,
    confidence
  }));
  const top = options[0];
  if (top.confidence === "high" || top.confidence === "medium") {
    return {
      url: top.url,
      title: top.title,
      confidence: top.confidence,
      options
    };
  }
  return {
    url: null,
    title: null,
    confidence: "low",
    options
  };
}
async function getSpotifyToken() {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  if (spotifyToken && Date.now() < spotifyToken.expires_at) {
    return spotifyToken.access_token;
  }
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: "grant_type=client_credentials"
  });
  if (!response.ok) return null;
  const data = await response.json();
  if (!data.access_token) return null;
  spotifyToken = {
    access_token: data.access_token,
    expires_at: Date.now() + ((data.expires_in ?? 3600) - 60) * 1e3
  };
  return spotifyToken.access_token;
}
async function searchSpotify(searchArtist, searchTitle) {
  const token = await getSpotifyToken();
  if (!token) return null;
  const cleanArtist = cleanForSearch(searchArtist);
  const cleanTitle = cleanForSearch(searchTitle);
  if (!cleanTitle) return null;
  const q = cleanArtist ? `track:${cleanTitle} artist:${cleanArtist}` : cleanTitle;
  const url = new URL("https://api.spotify.com/v1/search");
  url.searchParams.set("q", q);
  url.searchParams.set("type", "track");
  url.searchParams.set("limit", "5");
  const artistTokens = distinctiveTokens(normalize(cleanArtist));
  const titleTokens = distinctiveTokens(normalize(cleanTitle));
  try {
    const response = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) return null;
    const data = await response.json();
    const items = data.tracks?.items ?? [];
    for (const item of items) {
      const spotifyUrl = item.external_urls?.spotify;
      if (!spotifyUrl) continue;
      const candTitleSet = new Set(tokenize(normalize(item.name ?? "")));
      const candArtistNorm = normalize((item.artists ?? []).map((a) => a.name ?? "").join(" "));
      const candArtistSet = new Set(tokenize(candArtistNorm));
      if (artistTokens.length > 0) {
        if (tokenCoverage(artistTokens, candArtistSet) >= 0.5 && tokenCoverage(titleTokens, candTitleSet) >= 0.6) {
          return spotifyUrl;
        }
      } else {
        const combinedSet = /* @__PURE__ */ new Set([...candArtistSet, ...candTitleSet]);
        if (tokenCoverage(titleTokens, combinedSet) >= 0.75) {
          return spotifyUrl;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}
async function createYoutubeClient() {
  const { Innertube } = await import("youtubei.js");
  return Innertube.create();
}
async function resolveTrack(yt, track) {
  const itunes = await lookupItunes(track);
  const searchArtist = itunes?.artistName ?? track.artist ?? "";
  const searchTitle = itunes?.trackName ?? track.title;
  const displayArtist = searchArtist;
  const displayTitle = searchTitle;
  const [youtube, spotify] = await Promise.all([
    searchYoutube(yt, searchArtist, searchTitle).catch(() => ({
      url: null,
      title: null,
      confidence: "none",
      options: []
    })),
    searchSpotify(searchArtist, searchTitle).catch(() => null)
  ]);
  return {
    displayArtist,
    displayTitle,
    youtube: youtube.url,
    youtubeTitle: youtube.title,
    youtubeConfidence: youtube.confidence,
    youtubeOptions: youtube.options,
    spotify,
    artwork: itunes?.artworkUrl100?.replace("100x100bb", "200x200bb") ?? null
  };
}
async function resolveTracks(tracks, onProgress) {
  const yt = await createYoutubeClient();
  const results = [];
  for (let i = 0; i < tracks.length; i++) {
    const result = await resolveTrack(yt, tracks[i]);
    results.push(result);
    await onProgress?.(i + 1, tracks.length, result);
  }
  return results;
}

// lib/api-handler.ts
var config = {
  maxDuration: 300
};
function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}
function OPTIONS() {
  return json({ ok: true });
}
async function POST(request) {
  try {
    const body = await request.json();
    const tracks = body.tracks ?? [];
    if (!Array.isArray(tracks) || tracks.length === 0) {
      return json({ error: "Provide a non-empty tracks array." }, 400);
    }
    if (tracks.length > 100) {
      return json({ error: "Max 100 tracks per request." }, 400);
    }
    for (const track of tracks) {
      if (!track?.title || !track?.query) {
        return json({ error: "Each track needs title and query." }, 400);
      }
    }
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          await resolveTracks(tracks, (done, total, result) => {
            controller.enqueue(
              encoder.encode(JSON.stringify({ done, total, result }) + "\n")
            );
          });
          controller.close();
        } catch (error) {
          const message = error instanceof Error ? error.message : "Resolve failed";
          controller.enqueue(encoder.encode(JSON.stringify({ error: message }) + "\n"));
          controller.close();
        }
      }
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*"
      }
    });
  } catch (error) {
    console.error("resolve failed", error);
    return json({ error: "Invalid request body." }, 400);
  }
}
export {
  OPTIONS,
  POST,
  config
};
