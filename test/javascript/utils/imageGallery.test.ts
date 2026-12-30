import {
  clickedPhotoIndex,
  layoutImageGalleries,
} from "../../../app/javascript/react/lib/utils/imageGallery";

// PCORE-897: several photos in one message show as a grid, as in Slack. The
// HTML is MessagesHelper's: Trix's gallery div around one figure per photo
const photo = (n: number) =>
  `<figure class="attachment attachment--preview attachment--png" data-trix-content-type="image/png">
    <img src="/uploads/p${n}.png" alt="p${n}.png" class="attachment__preview-image attachment-link">
    <a href="/uploads/p${n}.png" target="_blank" class="attachment__fallback attachment-link"><figcaption class="attachment__caption"><span class="attachment__name">p${n}.png</span></figcaption></a>
  </figure>`;

const gallery = (count: number, trixCount = count) =>
  `<div>Photos</div><div class="attachment-gallery attachment-gallery--${trixCount}">\n${Array.from(
    { length: count },
    (_, i) => photo(i + 1)
  ).join("\n")}\n</div>`;

const render = (html: string) => {
  const template = document.createElement("template");
  template.innerHTML = layoutImageGalleries(html);
  return template.content;
};

describe("layoutImageGalleries", () => {
  it.each([
    [2, "attachment-gallery--2"],
    [3, "attachment-gallery--3"],
    [4, "attachment-gallery--4"],
    [5, "attachment-gallery--many"],
    [6, "attachment-gallery--many"],
  ])("lays out %i photos as %s", (count, className) => {
    const grid = render(gallery(count)).querySelector(".attachment-gallery")!;

    expect(grid.className).toBe(`attachment-gallery ${className}`);
    expect(grid.getAttribute("data-gallery-count")).toBe(String(count));
  });

  it("shows four tiles with +N on the fourth for five and more", () => {
    const content = render(gallery(6));
    const tiles = Array.from(content.querySelectorAll(".attachment-gallery > figure"));

    expect(tiles.map((tile) => tile.hasAttribute("data-gallery-hidden"))).toEqual([
      false, false, false, false, true, true,
    ]);
    const more = content.querySelectorAll(".attachment-gallery__more");
    expect(more).toHaveLength(1);
    expect(more[0].textContent).toBe("+2");
    expect(more[0].getAttribute("aria-hidden")).toBe("true");
    expect(more[0].closest("figure")).toBe(tiles[3]);
    // Every photo stays, for the viewer and a screen reader
    expect(content.querySelectorAll("img.attachment__preview-image")).toHaveLength(6);
  });

  it("has no +N for four or fewer", () => {
    expect(render(gallery(4)).querySelector(".attachment-gallery__more")).toBeNull();
    expect(render(gallery(4)).querySelector("[data-gallery-hidden]")).toBeNull();
  });

  it("counts the photos there, not Trix's stale class", () => {
    const grid = render(gallery(3, 5)).querySelector(".attachment-gallery")!;

    expect(grid.className).toBe("attachment-gallery attachment-gallery--3");
    expect(grid.getAttribute("data-gallery-count")).toBe("3");
  });

  it("leaves a single photo as it is", () => {
    const content = render(gallery(1));

    expect(content.querySelector(".attachment-gallery")).toBeNull();
    expect(content.querySelector("[data-gallery-count]")).toBeNull();
    expect(content.querySelectorAll("img.attachment__preview-image")).toHaveLength(1);
  });

  it("leaves a gallery holding something other than photos stacked", () => {
    const html = `<div class="attachment-gallery attachment-gallery--2">${photo(1)}<figure class="attachment attachment--file"><a href="/a.pdf">a.pdf</a></figure></div>`;

    expect(render(html).querySelector("[data-gallery-count]")).toBeNull();
  });

  it("returns HTML without a gallery unchanged", () => {
    const html = `<div>One photo</div>${photo(1)}`;
    expect(layoutImageGalleries(html)).toBe(html);
    expect(layoutImageGalleries("")).toBe("");
  });

  it("lays out each gallery in a message", () => {
    const content = render(gallery(2) + gallery(5));

    expect(
      Array.from(content.querySelectorAll("[data-gallery-count]")).map((g) =>
        g.getAttribute("data-gallery-count")
      )
    ).toEqual(["2", "5"]);
  });
});

describe("clickedPhotoIndex", () => {
  const setup = (count: number) => {
    const container = document.createElement("div");
    container.innerHTML = layoutImageGalleries(gallery(count));
    const photos = Array.from(container.querySelectorAll("img.attachment__preview-image"));
    return { container, photos };
  };

  it("opens the tile clicked", () => {
    const { photos } = setup(4);
    expect(clickedPhotoIndex(photos[2], photos)).toBe(2);
  });

  it("opens +N at the first photo it stands for", () => {
    const { container, photos } = setup(6);
    const more = container.querySelector(".attachment-gallery__more")!;
    expect(clickedPhotoIndex(more, photos)).toBe(4);
  });

  it("ignores a click on anything else", () => {
    const { container, photos } = setup(2);
    expect(clickedPhotoIndex(container.querySelector("div")!, photos)).toBeUndefined();
  });
});
