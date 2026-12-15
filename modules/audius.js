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
