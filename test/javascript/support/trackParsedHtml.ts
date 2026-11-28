export const PAYLOAD =
  '<img src=x onerror="window.__pwned=1"><a href="https://e.com">e</a>';

export type Pwned = Window & { __pwned?: number };

/**
 * jsdom loads no images, so it never fires `error` on its own. Collect every
 * tree the code under test parses into and fire `error` on its images: a
 * handler on an element of the live document runs, one in an inert
 * document doesn't.
 */
export function trackParsedHtml() {
  const roots: Node[] = [];
  const createElement = document.createElement.bind(document);
  const createSpy = jest
    .spyOn(document, "createElement")
    .mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const element = createElement(tagName, options);
      roots.push(element);
      return element;
    });
  const parse = DOMParser.prototype.parseFromString;
  jest
    .spyOn(DOMParser.prototype, "parseFromString")
    .mockImplementation(function (
      this: DOMParser,
      html: string,
      type: DOMParserSupportedType
    ) {
      const doc = parse.call(this, html, type);
      roots.push(doc);
      return doc;
    });

  return {
    createSpy,
    images: () =>
      roots.flatMap((root) =>
        Array.from(
          (root as ParentNode).querySelectorAll<HTMLImageElement>("img")
        )
      ),
    fireImageErrors() {
      this.images().forEach((img) => img.dispatchEvent(new Event("error")));
    },
  };
}
