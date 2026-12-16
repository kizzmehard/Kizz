// 8SPINE module: kizz One
// All kizz sources joined into one module: Audius, Internet Archive,
// Openverse, Wikimedia Commons and hearthis.at. Only full main tracks,
// no previews, exact main track matching, fast play and fast next
// track. Starter afrobeats tracks show on an empty search so there is
// always something to tap and try. This loader checks for the newest
// published kizz code on each app start, so updates arrive without
// reinstalling. An embedded copy is included as a reliable fallback.

const embeddedModule = (function () {
// 8SPINE module: kizz All Songs
// One search across Audius, Internet Archive, Openverse, Wikimedia
// Commons and hearthis.at. Only full main tracks. No previews.
// Exact song identification first, so the real main track wins.
// Fast play and fast next track through warmed and cached stream links.
// No account and no API key are needed.

const audiusModule = (function () {
// 8SPINE module: Audius
// Paste this whole file into 8SPINE as a custom module.
// No account and no API key are needed. Audius only asks for an
// app_name label, which is set below.
// Streams are MP3. Audius does not offer lossless files through
// this public route, so quality is labelled HIGH honestly.

const APP_NAME = '8SPINE_Timo_Module';
const FALLBACK_HOSTS = [
  'https://discoveryprovider.audius.co',
  'https://api.audius.co'
];
let hostsCache = null;
let hostsCacheAt = 0;
const HOSTS_CACHE_MS = 30 * 60 * 1000;

function asText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function normalize(value) {
  return asText(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function clampLimit(limit) {
  const parsed = Number(limit);
  if (!isFinite(parsed) || parsed <= 0) return 20;
  return Math.max(1, Math.min(50, Math.floor(parsed)));
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const opts = options || {};
  if (typeof AbortController === 'undefined') return fetch(url, opts);
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs || 15000);
  try {
    return await fetch(url, Object.assign({}, opts, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

async function getHosts() {
  if (hostsCache && Date.now() - hostsCacheAt < HOSTS_CACHE_MS) return hostsCache;
  let hosts = [];
  try {
    const res = await fetchWithTimeout('https://api.audius.co', {
      headers: { Accept: 'application/json' }
    }, 10000);
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.data)) {
        hosts = data.data.filter(function (host) {
          return typeof host === 'string' && host.indexOf('https://') === 0;
        });
      }
    }
  } catch (error) {
    hosts = [];
  }
  FALLBACK_HOSTS.forEach(function (host) {
    if (hosts.indexOf(host) === -1) hosts.push(host);
  });
  hostsCache = hosts.slice(0, 4);
  hostsCacheAt = Date.now();
  return hostsCache;
}

function withAppName(path) {
  return path + (path.indexOf('?') === -1 ? '?' : '&') +
    'app_name=' + encodeURIComponent(APP_NAME);
}

async function apiJson(path) {
  const hosts = await getHosts();
  let lastError = null;
  for (let i = 0; i < hosts.length; i++) {
    try {
      const res = await fetchWithTimeout(hosts[i] + withAppName(path), {
        headers: { Accept: 'application/json' }
      }, 15000);
      if (!res.ok) throw new Error('Audius request failed with HTTP ' + res.status);
      return await res.json();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Audius is unreachable right now');
}

function artworkUrl(track) {
  const art = track && track.artwork ? track.artwork : {};
  return asText(art['1000x1000'] || art['480x480'] || art['150x150']);
}

function isPlayable(track) {
  if (!track || !track.id || !track.title) return false;
  if (track.is_streamable === false) return false;
  if (track.is_delete === true || track.is_deleted === true) return false;
  if (track.access && track.access.stream === false) return false;
  return true;
}

function mapTrack(track) {
  const user = track.user || {};
  const albumBacklink = track.album_backlink || {};
  return {
    id: asText(track.id),
    title: asText(track.title),
    artist: asText(user.name) || asText(user.handle) || 'Unknown artist',
    artistId: asText(user.id),
    album: asText(albumBacklink.playlist_name) || asText(track.genre) || 'Audius',
    duration: Math.round(Number(track.duration) || 0),
    albumCover: artworkUrl(track),
    genre: asText(track.genre),
    playCount: Number(track.play_count) || 0
  };
}

function relevanceScore(track, query) {
  const phrase = normalize(query);
  const tokens = phrase.split(' ').filter(function (token) { return token.length > 1; });
  const title = normalize(track.title);
  const artist = normalize(track.artist);
  let score = 0;
  if (phrase && title.indexOf(phrase) !== -1) score += 30;
  if (phrase && artist.indexOf(phrase) !== -1) score += 20;
  tokens.forEach(function (token) {
    if (title.indexOf(token) !== -1) score += 6;
    if (artist.indexOf(token) !== -1) score += 4;
  });
  return score;
}

async function searchTracks(query, limit) {
  const wanted = clampLimit(limit);
  const text = asText(query);
  if (!text) return { tracks: [], total: 0 };
  const data = await apiJson(
    '/v1/tracks/search?query=' + encodeURIComponent(text) +
    '&limit=' + Math.min(50, wanted * 2)
  );
  const rows = data && Array.isArray(data.data) ? data.data : [];
  const seen = new Set();
  const scored = [];
  rows.filter(isPlayable).forEach(function (row, index) {
    const track = mapTrack(row);
    if (seen.has(track.id)) return;
    seen.add(track.id);
    scored.push({
      track: track,
      score: relevanceScore(track, text)
        + (track.duration >= 60 && track.duration <= 600 ? 4 : 0)
        - (track.duration > 1200 && !/\b(mix|set|live)\b/.test(normalize(text)) ? 25 : 0),
      index: index
    });
  });
  scored.sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });
  const tracks = scored.slice(0, wanted).map(function (entry) { return entry.track; });
  return { tracks: tracks, total: tracks.length };
}

async function fetchTrack(id) {
  const data = await apiJson('/v1/tracks/' + encodeURIComponent(asText(id)));
  const row = data && data.data ? data.data : null;
  if (!isPlayable(row)) throw new Error('Audius track is not streamable');
  return mapTrack(row);
}

async function verifyStream(url) {
  let res = await fetchWithTimeout(url, { method: 'HEAD' }, 12000);
  if (res.status === 403 || res.status === 405) {
    res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-0' }
    }, 12000);
  }
  if (!res.ok && res.status !== 206) {
    throw new Error('Stream check failed with HTTP ' + res.status);
  }
  const type = asText(res.headers && res.headers.get
    ? res.headers.get('content-type')
    : '').toLowerCase();
  if (type.indexOf('text/html') !== -1 || type.indexOf('application/json') !== -1) {
    throw new Error('Stream check did not return audio');
  }
}

async function getTrackStreamUrl(id, quality) {
  const trackId = asText(id);
  if (!trackId) throw new Error('Missing Audius track id');
  const track = await fetchTrack(trackId);
  const hosts = await getHosts();
  let lastError = null;
  for (let i = 0; i < hosts.length; i++) {
    const streamUrl = hosts[i] + withAppName(
      '/v1/tracks/' + encodeURIComponent(trackId) + '/stream'
    );
    try {
      await verifyStream(streamUrl);
      track.audioQuality = 'HIGH';
      track.format = 'MP3';
      return { streamUrl: streamUrl, track: track };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('No verified Audius stream for this track');
}

async function getAlbum(id) {
  const albumId = asText(id);
  if (!albumId) throw new Error('Missing Audius album id');
  try {
    const data = await apiJson('/v1/playlists/' + encodeURIComponent(albumId));
    const playlist = data && Array.isArray(data.data) ? data.data[0] : data && data.data;
    if (playlist && Array.isArray(playlist.tracks) && playlist.tracks.length) {
      const user = playlist.user || {};
      return {
        album: {
          id: asText(playlist.id) || albumId,
          title: asText(playlist.playlist_name) || 'Audius album',
          artist: asText(user.name) || asText(user.handle) || 'Unknown artist',
          albumCover: artworkUrl(playlist)
        },
        tracks: playlist.tracks.filter(isPlayable).map(mapTrack)
      };
    }
    throw new Error('Playlist has no tracks');
  } catch (error) {
    const track = await fetchTrack(albumId);
    return {
      album: {
        id: track.id,
        title: track.album,
        artist: track.artist,
        albumCover: track.albumCover
      },
      tracks: [track]
    };
  }
}

async function getArtist(id) {
  const text = asText(id);
  if (!text) throw new Error('Missing Audius artist id');
  let user = null;
  try {
    const data = await apiJson('/v1/users/' + encodeURIComponent(text));
    user = data && data.data ? data.data : null;
  } catch (error) {
    user = null;
  }
  if (!user || !user.id) {
    const data = await apiJson(
      '/v1/users/search?query=' + encodeURIComponent(text) + '&limit=5'
    );
    const rows = data && Array.isArray(data.data) ? data.data : [];
    user = rows[0] || null;
  }
  if (!user || !user.id) throw new Error('Audius artist not found');
  const data = await apiJson(
    '/v1/users/' + encodeURIComponent(user.id) + '/tracks?limit=20&sort=date'
  );
  const rows = data && Array.isArray(data.data) ? data.data : [];
  return {
    artist: {
      id: asText(user.id),
      name: asText(user.name) || asText(user.handle) || text,
      albumCover: asText(
        user.profile_picture &&
        (user.profile_picture['480x480'] || user.profile_picture['150x150'])
      )
    },
    tracks: rows.filter(isPlayable).map(mapTrack)
  };
}

return {
  id: 'audius',
  name: 'Audius',
  version: '1.0.0',
  labels: ['FREE', 'MP3', 'FAST'],
  searchTracks: searchTracks,
  getTrackStreamUrl: getTrackStreamUrl,
  getAlbum: getAlbum,
  getArtist: getArtist
};

})();

const archiveModule = (function () {
// 8SPINE module: Internet Archive Audio
// Paste this whole file into 8SPINE as a custom module.
// No account and no API key are needed.
// Search expands archive items into individual tracks.
// Streaming picks FLAC for LOSSLESS when available and verifies the
// chosen file answers before returning it, so the Stream Helper can
// move on to the next candidate when a file is dead.

const IA_BASE = 'https://archive.org';
const AUDIO_EXTENSIONS = ['flac', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'aiff'];
const metadataCache = new Map();
const CACHE_MS = 10 * 60 * 1000;

function asText(value) {
  if (Array.isArray(value)) return value.filter(Boolean).join(', ');
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function normalize(value) {
  return asText(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function clampLimit(limit) {
  const parsed = Number(limit);
  if (!isFinite(parsed) || parsed <= 0) return 20;
  return Math.max(1, Math.min(50, Math.floor(parsed)));
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const opts = options || {};
  if (typeof AbortController === 'undefined') return fetch(url, opts);
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs || 15000);
  try {
    return await fetch(url, Object.assign({}, opts, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url) {
  const res = await fetchWithTimeout(url, {
    headers: { Accept: 'application/json' }
  }, 20000);
  if (!res.ok) throw new Error('Internet Archive request failed with HTTP ' + res.status);
  return res.json();
}

function cleanQuery(query) {
  return asText(query)
    .replace(/["()[\]{}^~*?:\\\/]/g, ' ')
    .replace(/\b(AND|OR|NOT)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function searchUrl(query, rows) {
  const fields = ['identifier', 'title', 'creator', 'date', 'downloads', 'licenseurl', 'collection'];
  const parts = [
    'q=' + encodeURIComponent(query),
    'rows=' + rows,
    'page=1',
    'output=json',
    'sort%5B%5D=' + encodeURIComponent('downloads desc')
  ];
  fields.forEach(function (field) {
    parts.push('fl%5B%5D=' + encodeURIComponent(field));
  });
  return IA_BASE + '/advancedsearch.php?' + parts.join('&');
}

async function searchItems(query, rows) {
  const cleaned = cleanQuery(query);
  if (!cleaned) return [];
  const attempts = [
    '(' + cleaned + ') AND mediatype:(audio) AND -access-restricted-item:(true)',
    '(title:(' + cleaned + ') OR creator:(' + cleaned + ')) AND mediatype:(audio) AND -access-restricted-item:(true)'
  ];
  for (let i = 0; i < attempts.length; i++) {
    const data = await fetchJson(searchUrl(attempts[i], rows));
    const docs = data && data.response && Array.isArray(data.response.docs)
      ? data.response.docs
      : [];
    const usable = docs.filter(function (doc) { return doc && doc.identifier; });
    if (usable.length) return usable;
  }
  return [];
}

function getMetadata(identifier) {
  const cached = metadataCache.get(identifier);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.promise;
  const promise = fetchJson(IA_BASE + '/metadata/' + encodeURIComponent(identifier))
    .then(function (data) {
      if (!data || !data.metadata || !Array.isArray(data.files)) {
        throw new Error('Internet Archive item has no usable metadata: ' + identifier);
      }
      if (asText(data.metadata['access-restricted-item']).toLowerCase() === 'true') {
        throw new Error('Internet Archive item is access restricted: ' + identifier);
      }
      return data;
    })
    .catch(function (error) {
      metadataCache.delete(identifier);
      throw error;
    });
  metadataCache.set(identifier, { at: Date.now(), promise: promise });
  return promise;
}

function fileExtension(name) {
  const match = asText(name).toLowerCase().match(/\.([a-z0-9]+)$/);
  return match ? match[1] : '';
}

function isAudioFile(file) {
  if (!file || !file.name) return false;
  const name = asText(file.name).toLowerCase();
  if (AUDIO_EXTENSIONS.indexOf(fileExtension(name)) === -1) return false;
  if (/(^|[_\/-])(sample|preview|snippet)([_\/.-]|$)/.test(name)) return false;
  if (name.indexOf('spectrogram') !== -1) return false;
  return true;
}

function groupKey(name) {
  return asText(name)
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/([_-])(vbr|64kb|96kb|128kb|160kb|192kb|256kb|320kb)$/i, '')
    .toLowerCase();
}

function parseDuration(value) {
  const text = asText(value);
  if (!text) return 0;
  if (/^\d+(\.\d+)?$/.test(text)) return Math.round(Number(text));
  const parts = text.split(':').map(function (part) { return Number(part); });
  if (parts.some(function (part) { return !isFinite(part); })) return 0;
  return Math.round(parts.reduce(function (total, part) { return total * 60 + part; }, 0));
}

function humanizeStem(name) {
  const stem = asText(name).split('/').pop().replace(/\.[a-z0-9]+$/i, '');
  return stem
    .replace(/([_-])(vbr|64kb|96kb|128kb|160kb|192kb|256kb|320kb)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Untitled track';
}

function downloadUrl(identifier, fileName) {
  const encodedName = asText(fileName).split('/').map(encodeURIComponent).join('/');
  return IA_BASE + '/download/' + encodeURIComponent(identifier) + '/' + encodedName;
}

function coverUrl(identifier, files) {
  const images = (files || []).filter(function (file) {
    return file && ['jpg', 'jpeg', 'png'].indexOf(fileExtension(file.name)) !== -1;
  });
  images.sort(function (a, b) {
    const score = function (file) {
      const name = asText(file.name).toLowerCase();
      let value = 0;
      if (name.indexOf('cover') !== -1) value += 4;
      if (name.indexOf('front') !== -1) value += 3;
      if (name.indexOf('folder') !== -1) value += 2;
      if (name.indexOf('thumb') !== -1) value += 1;
      return value;
    };
    return score(b) - score(a);
  });
  if (images.length) return downloadUrl(identifier, images[0].name);
  return IA_BASE + '/services/img/' + encodeURIComponent(identifier);
}

function groupAudioFiles(files) {
  const groups = new Map();
  (files || []).filter(isAudioFile).forEach(function (file) {
    const key = groupKey(file.name);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(file);
  });
  return groups;
}

function trackFromGroup(identifier, item, key, files) {
  const metadata = item.metadata || {};
  const withTitle = files.filter(function (file) { return asText(file.title); })[0];
  const withLength = files.filter(function (file) { return parseDuration(file.length) > 0; })[0];
  const representative = withTitle || withLength || files[0];
  const trackNumber = Number(asText(representative.track).split('/')[0]);
  return {
    id: 'ia1:' + identifier + ':' + encodeURIComponent(key),
    title: asText(representative.title) || humanizeStem(representative.name),
    artist: asText(representative.creator) || asText(metadata.creator) || 'Unknown artist',
    album: asText(representative.album) || asText(metadata.title) || 'Internet Archive',
    duration: parseDuration((withLength || representative).length),
    albumCover: coverUrl(identifier, item.files),
    license: asText(metadata.licenseurl),
    trackNumber: isFinite(trackNumber) ? trackNumber : 0,
    formats: files.map(function (file) { return fileExtension(file.name); }),
    streamFiles: files.map(function (file) { return file.name; })
  };
}

function tracksFromItem(identifier, item) {
  const groups = groupAudioFiles(item.files);
  const tracks = [];
  groups.forEach(function (files, key) {
    tracks.push(trackFromGroup(identifier, item, key, files));
  });
  tracks.sort(function (a, b) {
    if (a.trackNumber && b.trackNumber && a.trackNumber !== b.trackNumber) {
      return a.trackNumber - b.trackNumber;
    }
    return a.title.localeCompare(b.title);
  });
  return tracks;
}

function relevanceScore(track, query) {
  const phrase = normalize(query);
  const tokens = phrase.split(' ').filter(function (token) { return token.length > 1; });
  const title = normalize(track.title);
  const artist = normalize(track.artist);
  const album = normalize(track.album);
  let score = 0;
  if (phrase && title.indexOf(phrase) !== -1) score += 30;
  if (phrase && artist.indexOf(phrase) !== -1) score += 20;
  tokens.forEach(function (token) {
    if (title.indexOf(token) !== -1) score += 6;
    if (artist.indexOf(token) !== -1) score += 4;
    if (album.indexOf(token) !== -1) score += 2;
  });
  return score;
}

async function settle(promise) {
  try {
    return { ok: true, value: await promise };
  } catch (error) {
    return { ok: false, error: error };
  }
}

async function searchTracks(query, limit) {
  const wanted = clampLimit(limit);
  const rows = Math.min(30, Math.max(wanted, 12));
  const items = await searchItems(query, rows);
  const perItemCap = Math.max(2, Math.ceil(wanted / 4));
  const found = [];
  const seen = new Set();

  for (let start = 0; start < items.length && found.length < wanted; start += 5) {
    const batch = items.slice(start, start + 5);
    const results = await Promise.all(batch.map(function (item, offset) {
      return settle(getMetadata(item.identifier)).then(function (result) {
        return { item: item, rank: start + offset, result: result };
      });
    }));

    results.forEach(function (entry) {
      if (!entry.result.ok) return;
      const tracks = tracksFromItem(entry.item.identifier, entry.result.value)
        .map(function (track) {
          return {
            track: track,
            score: relevanceScore(track, query)
              + (track.formats.indexOf('flac') !== -1 ? 3 : 0)
              + (track.duration >= 60 && track.duration <= 1200 ? 2 : 0)
              - (track.duration > 1800 ? 8 : 0),
            rank: entry.rank
          };
        })
        .sort(function (a, b) { return b.score - a.score; })
        .slice(0, perItemCap);

      tracks.forEach(function (entryTrack) {
        if (seen.has(entryTrack.track.id)) return;
        seen.add(entryTrack.track.id);
        found.push(entryTrack);
      });
    });
  }

  found.sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return a.rank - b.rank;
  });

  const tracks = found.slice(0, wanted).map(function (entry) {
    delete entry.track.formats;
    return entry.track;
  });
  return { tracks: tracks, total: tracks.length };
}

function estimatedKbps(file) {
  const size = Number(file && file.size);
  const duration = parseDuration(file && file.length);
  if (!isFinite(size) || size <= 0 || duration <= 0) return 0;
  return Math.round((size * 8) / duration / 1000);
}

function fileScore(file, quality) {
  const ext = fileExtension(file.name);
  const kbps = estimatedKbps(file);
  const wanted = asText(quality).toUpperCase();

  if (wanted === 'LOSSLESS') {
    if (ext === 'flac') return 1000;
    if (ext === 'wav' || ext === 'aiff') return 900;
    if (ext === 'm4a' || ext === 'aac') return 500 + Math.min(kbps, 320);
    if (ext === 'mp3') return 400 + Math.min(kbps, 320);
    return 300 + Math.min(kbps, 320);
  }

  if (wanted === 'LOW') {
    if (ext === 'flac' || ext === 'wav' || ext === 'aiff') return -1000;
    const target = kbps || 128;
    return 1000 - Math.abs(target - 96);
  }

  // HIGH favours a compatible file near 256 kbps over a huge lossless file.
  if (ext === 'mp3' || ext === 'm4a' || ext === 'aac') {
    return 1000 - Math.abs((kbps || 256) - 256);
  }
  if (ext === 'ogg' || ext === 'opus') return 700 - Math.abs((kbps || 192) - 192);
  if (ext === 'flac') return 500;
  return 300;
}

function qualityLabel(file) {
  const ext = fileExtension(file.name);
  if (ext === 'flac' || ext === 'wav' || ext === 'aiff') return 'LOSSLESS';
  return estimatedKbps(file) >= 160 || !estimatedKbps(file) ? 'HIGH' : 'LOW';
}

async function verifyStream(url) {
  let res = await fetchWithTimeout(url, { method: 'HEAD' }, 12000);
  if (res.status === 403 || res.status === 405) {
    res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-0' }
    }, 12000);
  }
  if (!res.ok && res.status !== 206) {
    throw new Error('Stream check failed with HTTP ' + res.status);
  }
  const type = asText(res.headers && res.headers.get
    ? res.headers.get('content-type')
    : '').toLowerCase();
  if (type.indexOf('text/html') !== -1) {
    throw new Error('Stream check returned a web page instead of audio');
  }
}

function parseTrackId(id) {
  const text = asText(id);
  if (text.indexOf('ia1:') !== 0) return { identifier: text, key: '' };
  const rest = text.slice(4);
  const splitAt = rest.indexOf(':');
  if (splitAt === -1) return { identifier: rest, key: '' };
  return {
    identifier: rest.slice(0, splitAt),
    key: decodeURIComponent(rest.slice(splitAt + 1))
  };
}

async function getTrackStreamUrl(id, quality) {
  const parsed = parseTrackId(id);
  if (!parsed.identifier) throw new Error('Missing Internet Archive track id');
  const item = await getMetadata(parsed.identifier);
  const groups = groupAudioFiles(item.files);

  let key = parsed.key;
  let files = key ? groups.get(key) : null;
  if (!files || !files.length) {
    const first = groups.entries().next();
    if (first.done) throw new Error('No playable audio file in this archive item');
    key = first.value[0];
    files = first.value[1];
  }

  const candidates = files.slice().sort(function (a, b) {
    return fileScore(b, quality) - fileScore(a, quality);
  });

  let lastError = null;
  for (let i = 0; i < candidates.length; i++) {
    const file = candidates[i];
    const streamUrl = downloadUrl(parsed.identifier, file.name);
    try {
      await verifyStream(streamUrl);
      const track = trackFromGroup(parsed.identifier, item, key, files);
      delete track.formats;
      track.audioQuality = qualityLabel(file);
      track.format = fileExtension(file.name).toUpperCase();
      return { streamUrl: streamUrl, track: track };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('No verified stream for this track');
}

async function getAlbum(id) {
  const parsed = parseTrackId(id);
  if (!parsed.identifier) throw new Error('Missing Internet Archive album id');
  const item = await getMetadata(parsed.identifier);
  const metadata = item.metadata || {};
  const tracks = tracksFromItem(parsed.identifier, item).map(function (track) {
    delete track.formats;
    return track;
  });
  return {
    album: {
      id: parsed.identifier,
      title: asText(metadata.title) || 'Internet Archive',
      artist: asText(metadata.creator) || 'Unknown artist',
      albumCover: coverUrl(parsed.identifier, item.files),
      license: asText(metadata.licenseurl)
    },
    tracks: tracks
  };
}

async function getArtist(id) {
  const name = asText(id);
  const result = await searchTracks(name, 20);
  return {
    artist: { id: name, name: name },
    tracks: result.tracks
  };
}

return {
  id: 'internet-archive-audio',
  name: 'Internet Archive Audio',
  version: '1.0.0',
  labels: ['FREE', 'FLAC', 'MP3'],
  searchTracks: searchTracks,
  getTrackStreamUrl: getTrackStreamUrl,
  getAlbum: getAlbum,
  getArtist: getArtist
};

})();


// Combined search across Audius, Internet Archive, Openverse, Wikimedia Commons and hearthis.at.
// Only full main tracks are returned. There are no previews.
// Covers, remixes and other variants are pushed far down so the main
// track by the real artist wins whenever a full stream exists.

const kizzSearchCache = new Map();
const kizzStreamCache = new Map();
const kizzTrackCache = new Map();
const kizzOpenverseUrls = new Map();
const kizzCommonsUrls = new Map();
const kizzHearthisUrls = new Map();
let kizzAudiusHostsPromise = null;

function kizzText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function kizzNormalize(value) {
  return kizzText(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function kizzLimit(limit) {
  const parsed = Number(limit);
  if (!isFinite(parsed) || parsed <= 0) return 20;
  return Math.max(1, Math.min(50, Math.floor(parsed)));
}

async function kizzFetchJson(url, timeoutMs) {
  let controller = null;
  let timer = null;
  const options = { headers: { Accept: 'application/json' } };
  if (typeof AbortController !== 'undefined') {
    controller = new AbortController();
    options.signal = controller.signal;
    timer = setTimeout(function () { controller.abort(); }, timeoutMs || 10000);
  }
  try {
    const res = await fetch(url, options);
    if (!res.ok) throw new Error('Request failed with HTTP ' + res.status);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function kizzRace(promise, timeoutMs, fallback) {
  return Promise.race([
    promise.catch(function () { return fallback; }),
    new Promise(function (resolve) {
      setTimeout(function () { resolve(fallback); }, timeoutMs);
    })
  ]);
}

function kizzScore(track, query) {
  const phrase = kizzNormalize(query);
  const tokens = phrase.split(' ').filter(function (t) { return t.length > 1; });
  const title = kizzNormalize(track.title);
  const artist = kizzNormalize(track.artist);
  const titleTokens = title.split(' ').filter(Boolean);
  const artistTokens = artist.split(' ').filter(Boolean);
  let score = 0;
  let titleHits = 0;
  let artistHits = 0;
  tokens.forEach(function (token) {
    if (titleTokens.indexOf(token) !== -1) titleHits++;
    if (artistTokens.indexOf(token) !== -1) artistHits++;
  });
  score += Math.min(36, titleHits * 6 + artistHits * 6);
  if (title === phrase) score += 25;
  if (phrase && title.indexOf(phrase) !== -1 && (artistHits > 0 || tokens.length <= 2)) score += 20;
  if (tokens.length > 1 && titleHits > 0 && artistHits > 0 &&
      titleHits + artistHits >= tokens.length) score += 30;
  const combined = titleTokens.concat(artistTokens).sort().join(' ');
  if (combined === tokens.slice().sort().join(' ')) score += 50;
  const variants = ['cover', 'remix', 'bootleg', 'mashup', 'karaoke',
    'tribute', 'nightcore', 'sped up', 'slowed', 'flip', 'ai cover',
    'instrumental', 'acapella', 'a cappella', 'live', 'acoustic', 'demo', 'radio edit', 'mix',
    'version', 'edit', 'rework', 'vip', 'extended'];
  variants.forEach(function (word) {
    if (title.indexOf(word) !== -1 && phrase.indexOf(word) === -1) score -= 90;
  });
  if (!track.preview) score += 35;
  if (track.duration >= 60 && track.duration <= 900) score += 3;
  if (track.duration > 1800) score -= 10;
  return score;
}


function kizzQueryVariants(query) {
  const words = kizzText(query).split(/\s+/).filter(Boolean);
  const variants = [query];
  if (words.length >= 3) {
    variants.push(words.slice(0, -2).join(' '));
  }
  return Array.from(new Set(variants.filter(function (v) { return v.trim(); })));
}

async function kizzSearchAudius(query, limit) {
  const variants = kizzQueryVariants(query);
  const results = await Promise.all(variants.map(function (term, index) {
    return audiusModule.searchTracks(term, index === 0 ? limit : Math.min(limit, 15))
      .catch(function () { return { tracks: [] }; });
  }));
  const seen = new Set();
  const merged = [];
  results.forEach(function (result) {
    result.tracks.forEach(function (track) {
      if (!seen.has(track.id)) { seen.add(track.id); merged.push(track); }
    });
  });
  return merged.map(function (track) {
    return Object.assign({}, track, {
      id: 'aud:' + track.id,
      source: 'Audius',
      preview: false
    });
  });
}

async function kizzSearchArchive(query, limit) {
  const result = await archiveModule.searchTracks(query, limit);
  return result.tracks.map(function (track) {
    return Object.assign({}, track, {
      source: 'Internet Archive',
      preview: false
    });
  });
}

async function kizzSearchOpenverse(query, limit) {
  const url = 'https://api.openverse.org/v1/audio/?q=' + encodeURIComponent(query) +
    '&page_size=' + limit + '&license_type=all&filter_dead=false';
  const data = await kizzFetchJson(url, 10000);
  const rows = data && Array.isArray(data.results) ? data.results : [];
  return rows.filter(function (row) {
    return row && row.id && row.title && row.url;
  }).map(function (row) {
    kizzOpenverseUrls.set('ov:' + row.id, row.url);
    return {
      id: 'ov:' + row.id,
      title: kizzText(row.title),
      artist: kizzText(row.creator) || 'Unknown artist',
      album: kizzText(row.source) || 'Openverse',
      duration: Math.round((Number(row.duration) || 0) / 1000),
      albumCover: kizzText(row.thumbnail),
      source: 'Openverse',
      preview: false,
      license: kizzText(row.license)
    };
  });
}


async function kizzSearchCommons(query, limit) {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json' +
    '&generator=search&gsrsearch=' + encodeURIComponent('filetype:audio ' + query) +
    '&gsrnamespace=6&gsrlimit=' + limit +
    '&prop=imageinfo&iiprop=url%7Csize%7Cmime%7Cextmetadata&iiurlwidth=500';
  const data = await kizzFetchJson(url, 8000);
  const pages = data && data.query && data.query.pages
    ? Object.values(data.query.pages) : [];
  return pages.map(function (page) {
    const info = page.imageinfo && page.imageinfo[0];
    if (!info || !info.url) return null;
    const mime = kizzText(info.mime).toLowerCase();
    if (mime.indexOf('audio/') !== 0 && mime !== 'application/ogg') return null;
    if (mime.indexOf('midi') !== -1) return null;
    const streamUrl = info.url.split('?')[0];
    const title = kizzText(page.title).replace(/^File:/, '')
      .replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ');
    const meta = info.extmetadata || {};
    const artist = kizzText(meta.Artist && meta.Artist.value)
      .replace(/<[^>]+>/g, '').trim() || 'Wikimedia Commons';
    const id = 'wm:' + encodeURIComponent(page.title);
    kizzCommonsUrls.set(id, streamUrl);
    return {
      id: id,
      title: title,
      artist: artist,
      album: 'Wikimedia Commons',
      duration: 0,
      albumCover: kizzText(info.thumburl),
      source: 'Wikimedia Commons',
      preview: false,
      license: kizzText(meta.LicenseShortName && meta.LicenseShortName.value)
    };
  }).filter(Boolean);
}


async function kizzSearchHearthis(query, limit) {
  const url = 'https://api-v2.hearthis.at/search/?t=' + encodeURIComponent(query) +
    '&page=1&count=' + Math.min(30, limit * 2);
  const data = await kizzFetchJson(url, 8000);
  const rows = Array.isArray(data) ? data : [];
  const wantsLong = /mix|set|live|session/i.test(query);
  return rows.filter(function (row) {
    if (!row || !row.id || !row.title || !row.stream_url) return false;
    if (String(row.private) === '1') return false;
    if (row.fan_exclusive_play) return false;
    const duration = Number(row.duration) || 0;
    if (!wantsLong && duration > 900) return false;
    return true;
  }).slice(0, limit).map(function (row) {
    const id = 'ht:' + row.id;
    kizzHearthisUrls.set(id, row.stream_url);
    return {
      id: id,
      title: kizzText(row.title),
      artist: kizzText(row.user && row.user.username) || 'Unknown artist',
      album: kizzText(row.genre) || 'hearthis.at',
      duration: Math.round(Number(row.duration) || 0),
      albumCover: kizzText(row.artwork_url),
      source: 'hearthis.at',
      preview: false
    };
  });
}


async function kizzIdentify(query) {
  // Metadata only: identify the exact song and artist so the legal
  // sources can be searched and ranked against the real main track.
  // No preview stream from this catalog is ever returned.
  try {
    const url = 'https://api.deezer.com/search?q=' + encodeURIComponent(query) +
      '&limit=5&order=RANKING';
    const data = await kizzFetchJson(url, 4000);
    const rows = data && Array.isArray(data.data) ? data.data : [];
    const tokens = kizzNormalize(query).split(' ').filter(function (t) { return t.length > 1; });
    let best = null;
    rows.forEach(function (row) {
      if (!row || !row.title || !row.artist) return;
      const title = kizzNormalize(row.title);
      const artist = kizzNormalize(row.artist.name);
      let hits = 0;
      tokens.forEach(function (token) {
        if (title.indexOf(token) !== -1 || artist.indexOf(token) !== -1) hits++;
      });
      const score = hits * 10 + Math.min(10, (Number(row.rank) || 0) / 100000);
      if (!best || score > best.score) {
        best = {
          score: score,
          title: kizzText(row.title),
          artist: kizzText(row.artist.name),
          duration: Math.round(Number(row.duration) || 0)
        };
      }
    });
    if (best && tokens.length && best.score >= tokens.length * 6) return best;
  } catch (error) {}
  return null;
}

function kizzCanonicalScore(track, canonical) {
  if (!canonical) return 0;
  let score = 0;
  const title = kizzNormalize(track.title)
    .replace(/^\d+\s+/, '')
    .replace(/\s+(feat|featuring|ft)\s+.*$/, '');
  const artist = kizzNormalize(track.artist);
  if (title === kizzNormalize(canonical.title)) score += 45;
  else if (title.indexOf(kizzNormalize(canonical.title)) !== -1) score += 15;
  if (artist === kizzNormalize(canonical.artist)) score += 45;
  else if (artist.indexOf(kizzNormalize(canonical.artist)) !== -1 ||
           kizzNormalize(canonical.artist).indexOf(artist) !== -1) score += 15;
  if (canonical.duration > 0 && track.duration > 0) {
    const diff = Math.abs(track.duration - canonical.duration);
    if (diff <= 5) score += 25;
    else if (diff <= 15) score += 12;
    else if (diff > 60) score -= 18;
  }
  return score;
}

// Starter tracks so the module is never an empty screen. An empty
// search, or searching afrobeats, instantly returns verified full
// main tracks in Timo taste, ready to tap. Each id and stream file
// was checked live on 2026-12-16. Normal searches are unchanged.
const KIZZ_STARTER_TRACKS = [
  { id: 'ia1:omah-lay-godly_202610:omah%20lay%20-%20godly', title: 'Godly', artist: 'Omah Lay', album: 'Godly', duration: 175, albumCover: 'https://archive.org/download/omah-lay-godly_202610/__ia_thumb.jpg', streamFiles: ['Omah Lay - Godly.mp3'], source: 'Internet Archive', preview: false },
  { id: 'ia1:essence-256k-1:essence(256k)', title: 'Essence', artist: 'Wizkid', album: 'Essence', duration: 248, albumCover: 'https://archive.org/download/essence-256k-1/__ia_thumb.jpg', streamFiles: ['Essence(256k).mp3'], source: 'Internet Archive', preview: false },
  { id: 'ia1:calm-down-trendhubnaija.com:calm%20down%20%7C%7C%20trendhubnaija.com', title: 'Calm Down', artist: 'Rema', album: 'Calm Down', duration: 220, albumCover: 'https://archive.org/download/calm-down-trendhubnaija.com/__ia_thumb.jpg', streamFiles: ['Calm Down || Trendhubnaija.com.mp3'], source: 'Internet Archive', preview: false },
  { id: 'aud:3G2OXJB', title: 'Unavailable', artist: 'Davido', album: 'Unavailable', duration: 169, albumCover: 'https://v.monophonic.digital/content/01J4030YZ3TC2HK0QC7GBDAGE7/1000x1000.jpg', source: 'Audius', preview: false },
  { id: 'aud:02bMyYV', title: 'Rush', artist: 'Ayra Starr', album: 'Rush', duration: 185, albumCover: 'https://audius-content-7.figment.io/content/QmaA3kf7WGvJEKdgoMhjghLZwCAKgXwqgboo3wjCTPEnQA/1000x1000.jpg', source: 'Audius', preview: false },
  { id: 'ia1:omah-lay-soso_202610:omah%20lay%20-%20soso', title: 'Soso', artist: 'Omah Lay', album: 'Soso', duration: 185, albumCover: 'https://archive.org/download/omah-lay-soso_202610/__ia_thumb.jpg', streamFiles: ['Omah Lay - Soso.mp3'], source: 'Internet Archive', preview: false },
  { id: 'aud:Jbk7p', title: 'African Queen', artist: '2Baba', album: 'African Queen', duration: 264, albumCover: 'https://v.monophonic.digital/content/QmPi5eMULBb5Taze7puyehkyn9NDh1nAn3aCc2vDFX9pEd/1000x1000.jpg', source: 'Audius', preview: false }
];

async function kizzStarterTracks(limit) {
  const wanted = kizzLimit(limit);
  const shown = KIZZ_STARTER_TRACKS.slice(0, wanted).map(function (track) {
    return Object.assign({}, track);
  });
  shown.forEach(function (track) {
    kizzTrackCache.set(track.id, track);
    kizzGetTrackStreamUrl(track.id, 'HIGH').catch(function () {});
  });
  return { tracks: shown, total: shown.length };
}

async function kizzSearchTracks(query, limit) {
  const wanted = kizzLimit(limit);
  const text = kizzText(query);
  const normalizedQuery = kizzNormalize(text);
  if (!text || normalizedQuery === 'afrobeats' || normalizedQuery === 'afrobeat') {
    return kizzStarterTracks(wanted);
  }
  const cacheKey = kizzNormalize(text) + '|' + wanted;
  const cached = kizzSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.result;
  const perSource = Math.min(20, Math.max(wanted, 12));
  const identifyPromise = kizzRace(kizzIdentify(text), 3000, null);
  const audiusPromise = kizzRace(kizzSearchAudius(text, perSource), 6000, []);
  const openversePromise = kizzRace(kizzSearchOpenverse(text, perSource), 5000, []);
  const commonsPromise = kizzRace(kizzSearchCommons(text, perSource), 5000, []);
  const hearthisPromise = kizzRace(kizzSearchHearthis(text, perSource), 5000, []);
  const archivePromise = kizzRace(kizzSearchArchive(text, perSource), 9000, []);
  const fastGroups = await Promise.all([audiusPromise, openversePromise, commonsPromise, hearthisPromise]);
  let canonical = null;
  function rank(groups) {
    const best = new Map();
    groups.forEach(function (tracks) {
      tracks.forEach(function (track) {
        const key = kizzNormalize(track.title) + '|' + kizzNormalize(track.artist);
        const scored = { track: track, score: kizzScore(track, text) + kizzCanonicalScore(track, canonical) };
        const existing = best.get(key);
        if (!existing || scored.score > existing.score) best.set(key, scored);
      });
    });
    return Array.from(best.values()).sort(function (a, b) { return b.score - a.score; });
  }
  canonical = await identifyPromise;
  let extraGroups = [];
  if (canonical) {
    const canonicalQuery = canonical.title + ' ' + canonical.artist;
    if (kizzNormalize(canonicalQuery) !== kizzNormalize(text)) {
      extraGroups = await Promise.all([
        kizzRace(kizzSearchAudius(canonicalQuery, perSource), 5000, []),
        kizzRace(kizzSearchArchive(canonicalQuery, perSource), 6000, [])
      ]);
    }
  }
  let ranked = rank(fastGroups.concat(extraGroups));
  const hasMainTrack = ranked.length && ranked[0].score >= 150;
  if (!hasMainTrack || ranked.length < Math.min(wanted, 6)) {
    const archiveTracks = await archivePromise;
    ranked = rank(fastGroups.concat(extraGroups, [archiveTracks]));
  }
  const tracks = ranked.slice(0, wanted).map(function (entry) { return entry.track; });
  tracks.forEach(function (track) { kizzTrackCache.set(track.id, track); });
  const result = { tracks: tracks, total: tracks.length };
  kizzSearchCache.set(cacheKey, { at: Date.now(), result: result });
  // Warm the stream links for the top results in the background so
  // pressing play and skipping to the next track feels instant.
  tracks.slice(0, 8).forEach(function (track) {
    kizzGetTrackStreamUrl(track.id, 'HIGH').catch(function () {});
  });
  return result;
}

async function kizzVerifyStream(url) {
  let res = await fetch(url, { method: 'HEAD' });
  if (res.status === 403 || res.status === 405) {
    res = await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-0' } });
  }
  if (!res.ok && res.status !== 206) {
    throw new Error('Stream check failed with HTTP ' + res.status);
  }
  const type = kizzText(res.headers && res.headers.get
    ? res.headers.get('content-type') : '').toLowerCase();
  if (type.indexOf('text/html') !== -1 || type.indexOf('application/json') !== -1) {
    throw new Error('Stream check did not return audio');
  }
}

async function kizzOpenverseStream(id) {
  const data = await kizzFetchJson(
    'https://api.openverse.org/v1/audio/' + encodeURIComponent(id) + '/', 10000);
  if (!data || !data.url) throw new Error('Openverse stream is not available');
  await kizzVerifyStream(data.url);
  return {
    streamUrl: data.url,
    track: {
      id: 'ov:' + data.id,
      title: kizzText(data.title),
      artist: kizzText(data.creator) || 'Unknown artist',
      album: kizzText(data.source) || 'Openverse',
      duration: Math.round((Number(data.duration) || 0) / 1000),
      albumCover: kizzText(data.thumbnail),
      source: 'Openverse',
      preview: false,
      license: kizzText(data.license),
      audioQuality: 'HIGH'
    }
  };
}

async function kizzAudiusHosts() {
  if (!kizzAudiusHostsPromise) {
    kizzAudiusHostsPromise = kizzFetchJson('https://api.audius.co', 6000)
      .then(function (data) {
        const hosts = data && Array.isArray(data.data) ? data.data : [];
        return hosts.length ? hosts : ['https://discoveryprovider.audius.co'];
      })
      .catch(function () { return ['https://discoveryprovider.audius.co']; });
  }
  return kizzAudiusHostsPromise;
}

async function kizzResolveStream(id, quality) {
  const text = kizzText(id);
  if (text.indexOf('aud:') === 0) {
    const known = kizzTrackCache.get(text);
    if (known) {
      const hosts = await kizzAudiusHosts();
      return {
        streamUrl: hosts[0] + '/v1/tracks/' + encodeURIComponent(text.slice(4)) +
          '/stream?app_name=8SPINE_Timo_Module',
        track: Object.assign({}, known, { audioQuality: 'HIGH', format: 'MP3' })
      };
    }
    const result = await audiusModule.getTrackStreamUrl(text.slice(4), quality);
    result.track.id = text;
    result.track.source = 'Audius';
    result.track.preview = false;
    return result;
  }
  if (text.indexOf('ht:') === 0) {
    const knownUrl = kizzHearthisUrls.get(text);
    const knownTrack = kizzTrackCache.get(text);
    if (knownUrl && knownTrack) {
      return {
        streamUrl: knownUrl,
        track: Object.assign({}, knownTrack, { audioQuality: 'HIGH', format: 'MP3' })
      };
    }
    throw new Error('hearthis.at track needs a fresh search');
  }
  if (text.indexOf('wm:') === 0) {
    const knownUrl = kizzCommonsUrls.get(text);
    const knownTrack = kizzTrackCache.get(text);
    if (knownUrl && knownTrack) {
      return {
        streamUrl: knownUrl,
        track: Object.assign({}, knownTrack, { audioQuality: 'HIGH' })
      };
    }
    const found = await kizzSearchCommons(
      decodeURIComponent(text.slice(3)).replace(/^File:/, ''), 5);
    const match = found.filter(function (track) { return track.id === text; })[0] || found[0];
    if (!match) throw new Error('Wikimedia Commons track not found');
    return {
      streamUrl: kizzCommonsUrls.get(match.id),
      track: Object.assign({}, match, { audioQuality: 'HIGH' })
    };
  }
  if (text.indexOf('ov:') === 0) {
    const knownUrl = kizzOpenverseUrls.get(text);
    const knownTrack = kizzTrackCache.get(text);
    if (knownUrl && knownTrack) {
      return {
        streamUrl: knownUrl,
        track: Object.assign({}, knownTrack, { audioQuality: 'HIGH' })
      };
    }
    return kizzOpenverseStream(text.slice(3));
  }
  const knownArchive = kizzTrackCache.get(text);
  if (knownArchive && Array.isArray(knownArchive.streamFiles) &&
      knownArchive.streamFiles.length && text.indexOf('ia1:') === 0) {
    const identifier = text.slice(4).split(':')[0];
    const wantedExt = kizzText(quality).toUpperCase() === 'LOSSLESS'
      ? ['flac', 'wav', 'aiff', 'mp3', 'm4a', 'ogg']
      : ['mp3', 'm4a', 'aac', 'ogg', 'flac', 'wav'];
    let chosen = knownArchive.streamFiles[0];
    for (let i = 0; i < wantedExt.length; i++) {
      const match = knownArchive.streamFiles.filter(function (name) {
        return name.toLowerCase().endsWith('.' + wantedExt[i]);
      })[0];
      if (match) { chosen = match; break; }
    }
    const encoded = chosen.split('/').map(encodeURIComponent).join('/');
    const track = Object.assign({}, knownArchive);
    delete track.formats;
    delete track.streamFiles;
    track.source = 'Internet Archive';
    track.preview = false;
    track.format = chosen.split('.').pop().toUpperCase();
    track.audioQuality = track.format === 'FLAC' ? 'LOSSLESS' : 'HIGH';
    return {
      streamUrl: 'https://archive.org/download/' +
        encodeURIComponent(identifier) + '/' + encoded,
      track: track
    };
  }
  const result = await archiveModule.getTrackStreamUrl(text, quality);
  result.track.source = 'Internet Archive';
  result.track.preview = false;
  return result;
}

async function kizzGetTrackStreamUrl(id, quality) {
  const key = kizzText(id) + '|' + kizzText(quality || 'HIGH');
  if (!kizzStreamCache.has(key)) {
    const promise = Promise.race([
      kizzResolveStream(id, quality),
      new Promise(function (resolve, reject) {
        setTimeout(function () { reject(new Error('Stream lookup timed out')); }, 20000);
      })
    ]);
    promise.catch(function () { kizzStreamCache.delete(key); });
    kizzStreamCache.set(key, promise);
  }
  return kizzStreamCache.get(key);
}

async function kizzGetAlbum(id) {
  const text = kizzText(id);
  if (text.indexOf('aud:') === 0) return audiusModule.getAlbum(text.slice(4));
  if (text.indexOf('ht:') === 0) {
    const knownUrl = kizzHearthisUrls.get(text);
    const knownTrack = kizzTrackCache.get(text);
    if (knownUrl && knownTrack) {
      return {
        streamUrl: knownUrl,
        track: Object.assign({}, knownTrack, { audioQuality: 'HIGH', format: 'MP3' })
      };
    }
    throw new Error('hearthis.at track needs a fresh search');
  }
  if (text.indexOf('wm:') === 0) {
    const knownUrl = kizzCommonsUrls.get(text);
    const knownTrack = kizzTrackCache.get(text);
    if (knownUrl && knownTrack) {
      return {
        streamUrl: knownUrl,
        track: Object.assign({}, knownTrack, { audioQuality: 'HIGH' })
      };
    }
    const found = await kizzSearchCommons(
      decodeURIComponent(text.slice(3)).replace(/^File:/, ''), 5);
    const match = found.filter(function (track) { return track.id === text; })[0] || found[0];
    if (!match) throw new Error('Wikimedia Commons track not found');
    return {
      streamUrl: kizzCommonsUrls.get(match.id),
      track: Object.assign({}, match, { audioQuality: 'HIGH' })
    };
  }
  if (text.indexOf('ov:') === 0) {
    const stream = await kizzOpenverseStream(text.slice(3));
    return {
      album: {
        id: stream.track.id,
        title: stream.track.album,
        artist: stream.track.artist,
        albumCover: stream.track.albumCover
      },
      tracks: [stream.track]
    };
  }
  return archiveModule.getAlbum(text);
}

async function kizzGetArtist(id) {
  const text = kizzText(id);
  const result = await kizzSearchTracks(text.replace(/^(aud|ov):/, ''), 20);
  return {
    artist: { id: text, name: text.replace(/^(aud|ov):/, '') },
    tracks: result.tracks
  };
}

return {
  id: 'kizz-all-songs',
  name: 'kizz All Songs',
  version: '2.6.0',
  labels: ['ALL SONGS', 'FULL', 'MAIN TRACK', 'FAST'],
  searchTracks: kizzSearchTracks,
  getTrackStreamUrl: kizzGetTrackStreamUrl,
  getAlbum: kizzGetAlbum,
  getArtist: kizzGetArtist,
  getHome: kizzStarterTracks,
  getTrending: kizzStarterTracks,
  getPopular: kizzStarterTracks,
  getRecommendations: kizzStarterTracks,
  browse: kizzStarterTracks
};

})();

// kizz One loader: always tries the newest published kizz All Songs code
// first, so updates reach the app without reinstalling the module.
// If the update fetch fails or is slow, the embedded copy below is used,
// so playback never depends on the update check.

const KIZZ_REMOTE_URL =
  'https://raw.githubusercontent.com/kizzmehard/Kizz/main/modules/kizz-all.js';
let kizzRemotePromise = null;
let kizzRemoteModule = null;
let kizzActiveModule = null;

function kizzLoadRemote() {
  if (kizzRemoteModule) return Promise.resolve(kizzRemoteModule);
  if (!kizzRemotePromise) {
    kizzRemotePromise = (async function () {
      let controller = null;
      let timer = null;
      const options = { headers: { Accept: 'text/plain' } };
      if (typeof AbortController !== 'undefined') {
        controller = new AbortController();
        options.signal = controller.signal;
        timer = setTimeout(function () { controller.abort(); }, 2500);
      }
      try {
        const res = await fetch(KIZZ_REMOTE_URL, options);
        if (!res.ok) throw new Error('Update fetch failed');
        const code = await res.text();
        if (!code || code.length < 1000) throw new Error('Update was empty');
        const loaded = new Function(code)();
        if (!loaded || typeof loaded.searchTracks !== 'function' ||
            typeof loaded.getTrackStreamUrl !== 'function') {
          throw new Error('Update was not a valid module');
        }
        kizzRemoteModule = loaded;
        return loaded;
      } finally {
        if (timer) clearTimeout(timer);
      }
    })().catch(function () {
      kizzRemotePromise = null;
      return embeddedModule;
    });
  }
  return kizzRemotePromise;
}

async function kizzActive() {
  if (kizzActiveModule) return kizzActiveModule;
  kizzActiveModule = await Promise.race([
    kizzLoadRemote(),
    new Promise(function (resolve) {
      setTimeout(function () { resolve(embeddedModule); }, 2600);
    })
  ]);
  return kizzActiveModule;
}

return {
  id: 'kizz-one',
  name: 'kizz One',
  version: '3.0.0',
  labels: ['ALL SONGS', 'FULL', 'MAIN TRACK', 'FAST', 'AUTO UPDATE'],
  searchTracks: async function (query, limit) {
    const active = await kizzActive();
    return active.searchTracks(query, limit);
  },
  getTrackStreamUrl: async function (id, quality) {
    const active = await kizzActive();
    return active.getTrackStreamUrl(id, quality);
  },
  getAlbum: async function (id) {
    const active = await kizzActive();
    return active.getAlbum(id);
  },
  getArtist: async function (id) {
    const active = await kizzActive();
    return active.getArtist(id);
  },
  getHome: async function (limit) {
    const active = await kizzActive();
    return active.getHome ? active.getHome(limit) : active.searchTracks('', limit);
  },
  getTrending: async function (limit) {
    const active = await kizzActive();
    return active.getTrending ? active.getTrending(limit) : active.searchTracks('', limit);
  },
  getPopular: async function (limit) {
    const active = await kizzActive();
    return active.getPopular ? active.getPopular(limit) : active.searchTracks('', limit);
  },
  getRecommendations: async function (limit) {
    const active = await kizzActive();
    return active.getRecommendations ? active.getRecommendations(limit) : active.searchTracks('', limit);
  },
  browse: async function (limit) {
    const active = await kizzActive();
    return active.browse ? active.browse(limit) : active.searchTracks('', limit);
  }
};
