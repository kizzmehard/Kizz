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
