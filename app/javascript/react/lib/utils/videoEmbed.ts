export type VideoProvider = "youtube" | "vimeo";

export interface VideoEmbed {
  provider: VideoProvider;
  embedUrl: string;
}

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com"]);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

// "90", "90s", "1m30s", "1h2m3s" → seconds; anything else → null
const parseStartSeconds = (value: string | null): number | null => {
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value) || null;
  const match = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match || !match[0]) return null;
  const [, h = "0", m = "0", s = "0"] = match;
  return Number(h) * 3600 + Number(m) * 60 + Number(s) || null;
};

const youtubeId = (url: URL): string | null => {
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);
  if (host === "youtu.be") return segments[0] ?? null;
  if (!YOUTUBE_HOSTS.has(host)) return null;
  if (url.pathname === "/watch") return url.searchParams.get("v");
  if (segments[0] === "shorts") return segments[1] ?? null;
  return null;
};

// The click-to-play player for a YouTube or Vimeo page link, as Slack's
// video unfurls: YouTube's no-cookie host, Vimeo's do-not-track player.
// Any other link → null.
export const videoEmbed = (link: string): VideoEmbed | null => {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const start = parseStartSeconds(url.searchParams.get("t") ?? url.searchParams.get("start"));

  const id = youtubeId(url);
  if (id !== null) {
    if (!YOUTUBE_ID.test(id)) return null;
    const embedUrl = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1${start ? `&start=${start}` : ""}`;
    return { provider: "youtube", embedUrl };
  }

  if (VIMEO_HOSTS.has(url.hostname.toLowerCase())) {
    const match = url.pathname.match(/^\/(\d+)\/?$/);
    if (!match) return null;
    // Vimeo also links a time as #t=90s
    const vimeoStart = start ?? parseStartSeconds(url.hash.match(/^#t=(.+)$/)?.[1] ?? null);
    const embedUrl = `https://player.vimeo.com/video/${match[1]}?autoplay=1&dnt=1${vimeoStart ? `#t=${vimeoStart}s` : ""}`;
    return { provider: "vimeo", embedUrl };
  }

  return null;
};
