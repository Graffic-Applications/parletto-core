import { videoEmbed } from "../../../app/javascript/react/lib/utils/videoEmbed";

const ID = "dQw4w9WgXcQ";
const nocookie = (query = "") => `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1${query}`;

describe("videoEmbed", () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&list=PL123`,
    `https://m.youtube.com/watch?v=${ID}`,
    `http://www.youtube.com/watch?feature=share&v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://youtube.com/shorts/${ID}/`,
  ])("embeds %s from youtube-nocookie", (url) => {
    expect(videoEmbed(url)).toEqual({ provider: "youtube", embedUrl: nocookie() });
  });

  it("carries a YouTube t= or start= over as start", () => {
    expect(videoEmbed(`https://youtu.be/${ID}?t=42`)?.embedUrl).toBe(nocookie("&start=42"));
    expect(videoEmbed(`https://www.youtube.com/watch?v=${ID}&t=1m30s`)?.embedUrl).toBe(nocookie("&start=90"));
    expect(videoEmbed(`https://www.youtube.com/watch?v=${ID}&t=1h2m3s`)?.embedUrl).toBe(nocookie("&start=3723"));
    expect(videoEmbed(`https://www.youtube.com/watch?v=${ID}&start=7`)?.embedUrl).toBe(nocookie("&start=7"));
    expect(videoEmbed(`https://www.youtube.com/watch?v=${ID}&t=nonsense`)?.embedUrl).toBe(nocookie());
    expect(videoEmbed(`https://www.youtube.com/watch?v=${ID}&t=0`)?.embedUrl).toBe(nocookie());
  });

  it("embeds a Vimeo video with do-not-track, carrying its time over", () => {
    const player = "https://player.vimeo.com/video/76979871?autoplay=1&dnt=1";
    expect(videoEmbed("https://vimeo.com/76979871")).toEqual({ provider: "vimeo", embedUrl: player });
    expect(videoEmbed("https://www.vimeo.com/76979871/")?.embedUrl).toBe(player);
    expect(videoEmbed("https://vimeo.com/76979871#t=95s")?.embedUrl).toBe(`${player}#t=95s`);
    expect(videoEmbed("https://vimeo.com/76979871?t=1m5s")?.embedUrl).toBe(`${player}#t=65s`);
  });

  it.each([
    "https://example.com/watch?v=dQw4w9WgXcQ",
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `https://evilyoutube.com/watch?v=${ID}`,
    `https://youtu.be.evil.example/${ID}`,
    "https://vimeo.com.evil.example/76979871",
    "https://www.youtube.com/",
    "https://www.youtube.com/channel/UC123",
    "https://www.youtube.com/watch",
    "https://www.youtube.com/watch?v=short",
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ"><script>',
    "https://youtu.be/",
    "https://vimeo.com/channels/staffpicks",
    "https://vimeo.com/76979871/abc",
    `javascript:alert(1)//youtu.be/${ID}`,
    `ftp://youtu.be/${ID}`,
    "not a url",
  ])("returns null for %s", (url) => {
    expect(videoEmbed(url)).toBeNull();
  });
});
