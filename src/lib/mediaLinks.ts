export type MaterialKind = 'youtube' | 'web' | 'pdf' | 'doc';

export interface ParsedYouTubeEmbed {
  embedUrl: string;
  watchUrl: string;
  kind: 'video' | 'playlist' | 'video_in_playlist';
  videoId: string | null;
  playlistId: string | null;
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

function parseStartSeconds(raw: string | null): number {
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Math.min(86400, Number(raw));
  const h = raw.match(/(\d+)h/i);
  const m = raw.match(/(\d+)m/i);
  const s = raw.match(/(\d+)s/i);
  const total =
    (h ? Number(h[1]) * 3600 : 0) +
    (m ? Number(m[1]) * 60 : 0) +
    (s ? Number(s[1]) : 0);
  return Math.min(86400, total);
}

const VALID_VIDEO_ID = /^[a-zA-Z0-9_-]{6,20}$/;
const VALID_PLAYLIST_ID = /^[a-zA-Z0-9_-]{8,64}$/;

export function parseYouTubeEmbedUrl(rawUrl: string): ParsedYouTubeEmbed | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  let videoId: string | null = null;
  const listParam = parsed.searchParams.get('list');
  const playlistId = listParam && VALID_PLAYLIST_ID.test(listParam) ? listParam : null;
  const startSeconds = parseStartSeconds(parsed.searchParams.get('t') || parsed.searchParams.get('start'));

  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (VALID_VIDEO_ID.test(seg)) videoId = seg;
  } else {
    const vParam = parsed.searchParams.get('v');
    if (vParam && VALID_VIDEO_ID.test(vParam)) {
      videoId = vParam;
    } else {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
        VALID_VIDEO_ID.test(parts[1])
      ) {
        videoId = parts[1];
      }
    }
  }

  const query = new URLSearchParams();
  query.set('rel', '0');
  query.set('modestbranding', '1');
  if (startSeconds > 0) query.set('start', String(startSeconds));

  if (videoId && playlistId) {
    query.set('list', playlistId);
    return {
      embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${query.toString()}`,
      watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&list=${encodeURIComponent(playlistId)}`,
      kind: 'video_in_playlist',
      videoId,
      playlistId,
    };
  }

  if (videoId) {
    return {
      embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${query.toString()}`,
      watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
      kind: 'video',
      videoId,
      playlistId: null,
    };
  }

  if (playlistId) {
    query.set('list', playlistId);
    return {
      embedUrl: `https://www.youtube-nocookie.com/embed/videoseries?${query.toString()}`,
      watchUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
      kind: 'playlist',
      videoId: null,
      playlistId,
    };
  }

  return null;
}

export function isYouTubeUrl(rawUrl: string): boolean {
  return Boolean(parseYouTubeEmbedUrl(rawUrl));
}

export interface ClassifiedMaterialUrl {
  url: string;
  kind: MaterialKind;
  hostLabel: string;
  suggestedTitle: string;
}

export function classifyMaterialUrl(rawUrl: string): ClassifiedMaterialUrl | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathLower = parsed.pathname.toLowerCase();

  let kind: MaterialKind = 'web';
  if (YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) {
    kind = 'youtube';
  } else if (pathLower.endsWith('.pdf') || parsed.searchParams.get('format') === 'pdf') {
    kind = 'pdf';
  } else if (
    host === 'docs.google.com' ||
    host === 'drive.google.com' ||
    host === 'notion.so' ||
    host.endsWith('.notion.site') ||
    host === 'developer.mozilla.org' ||
    host === 'github.com' ||
    pathLower.includes('/docs/') ||
    pathLower.includes('/documentation/') ||
    pathLower.includes('/wiki/')
  ) {
    kind = 'doc';
  }

  const lastSegment = parsed.pathname
    .split('/')
    .filter(Boolean)
    .pop() || '';
  const cleanedSegment = decodeURIComponent(lastSegment)
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();

  const suggestedTitle =
    cleanedSegment && cleanedSegment.length >= 3 && !/^(watch|playlist|index)$/i.test(cleanedSegment)
      ? cleanedSegment.slice(0, 120)
      : host;

  return {
    url: parsed.toString().slice(0, 500),
    kind,
    hostLabel: host,
    suggestedTitle,
  };
}

export function extractUrlsFromText(input: string, maxUrls = 15): string[] {
  const candidates = input.match(/https?:\/\/[^\s<>"')\]}]+/gi) || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of candidates) {
    const cleaned = raw.replace(/[.,;!?]+$/, '');
    const classified = classifyMaterialUrl(cleaned);
    if (!classified) continue;
    if (seen.has(classified.url)) continue;
    seen.add(classified.url);
    out.push(classified.url);
    if (out.length >= maxUrls) break;
  }
  return out;
}
