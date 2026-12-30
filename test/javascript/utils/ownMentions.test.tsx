/**
 * Mentions of the viewer (@them, @channel, @here, their user groups) get
 * Slack's highlighted chip; other people's and groups' chips stay plain
 * (PCORE-916).
 */
import React, { act } from "react";
import fs from "fs";
import path from "path";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  markOwnMentions,
  OWN_MENTION_CLASS,
  useOwnMentionGroups,
} from "../../../app/javascript/react/lib/utils/ownMentions";
import { USER_GROUPS_QUERY_KEY } from "../../../app/javascript/react/lib/hooks/useMentionAutocomplete";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const chip = (text: string, attrs = "") =>
  `<figure data-trix-content-type="text/x-mention"><span class="mention"${attrs}>${text}</span></figure>`;

const MESSAGE = `<div>${[
  chip("@Ada Lovelace"),
  chip("@Bea"),
  chip("@channel", ' data-mention-keyword="channel"'),
  chip("@here", ' data-mention-keyword="here"'),
  chip("@design", ' data-mention-group="design"'),
  chip("@ops", ' data-mention-group="ops"'),
].join(" ")}</div>`;

const highlighted = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return Array.from(div.querySelectorAll(`span.mention.${OWN_MENTION_CLASS}`)).map(
    (span) => span.textContent
  );
};

describe("markOwnMentions", () => {
  it("marks the viewer, @channel, @here and the viewer's groups only", () => {
    const html = markOwnMentions(MESSAGE, { name: "Ada Lovelace", groups: ["design"] });
    expect(highlighted(html)).toEqual(["@Ada Lovelace", "@channel", "@here", "@design"]);
  });

  it("leaves other people's chips plain", () => {
    const html = markOwnMentions(MESSAGE, { name: "Bea", groups: [] });
    expect(highlighted(html)).toEqual(["@Bea", "@channel", "@here"]);
  });

  it("matches the name exactly, not a longer name that starts with it", () => {
    const html = markOwnMentions(chip("@Ada Lovelace"), { name: "Ada" });
    expect(highlighted(html)).toEqual([]);
  });

  it("matches a group handle whatever its case", () => {
    const html = markOwnMentions(chip("@Design", ' data-mention-group="Design"'), {
      groups: ["design"],
    });
    expect(highlighted(html)).toEqual(["@Design"]);
  });

  it("returns the HTML as it was when nothing is the viewer's", () => {
    const html = `<div>${chip("@Bea")} hi</div>`;
    expect(markOwnMentions(html, { name: "Ada" })).toBe(html);
    expect(markOwnMentions("<div>no chips</div>", { name: "Ada" })).toBe("<div>no chips</div>");
  });

  it("marks a chip once when run again", () => {
    const once = markOwnMentions(chip("@here", ' data-mention-keyword="here"'), {});
    expect(markOwnMentions(once, {})).toBe(once);
  });
});

describe("the mention--me style", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "../../../app/assets/tailwind/application.css"),
    "utf8"
  );

  it("has a light and a dark theme look", () => {
    expect(css).toMatch(/\n\.mention\.mention--me \{[^}]*background-color/);
    expect(css).toMatch(/\n\.dark \.mention\.mention--me \{[^}]*background-color/);
  });
});

describe("useOwnMentionGroups", () => {
  let container: HTMLDivElement;
  let root: Root;
  let seen: string[] = [];

  const Probe: React.FC<{ userId?: number; needed: boolean }> = ({ userId, needed }) => {
    seen = useOwnMentionGroups(userId, needed);
    return null;
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    seen = [];
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const client = () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(USER_GROUPS_QUERY_KEY, {
      success: true,
      user_groups: [
        { id: 1, handle: "design", name: "Design", member_ids: [1, 2], member_count: 2 },
        { id: 2, handle: "ops", name: "Ops", member_ids: [2], member_count: 1 },
      ],
    });
    return queryClient;
  };

  it("lists the handles of the groups the viewer belongs to", () => {
    const queryClient = client();
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <Probe userId={1} needed />
        </QueryClientProvider>
      );
    });
    expect(seen).toEqual(["design"]);
  });

  it("follows a change to the groups", () => {
    const queryClient = client();
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <Probe userId={1} needed />
        </QueryClientProvider>
      );
    });
    act(() => {
      queryClient.setQueryData(USER_GROUPS_QUERY_KEY, {
        success: true,
        user_groups: [{ id: 2, handle: "ops", name: "Ops", member_ids: [1, 2], member_count: 2 }],
      });
    });
    expect(seen).toEqual(["ops"]);
  });

  it("reads nothing when no group chip needs it, or without a query client", () => {
    const queryClient = client();
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <Probe userId={1} needed={false} />
        </QueryClientProvider>
      );
    });
    expect(seen).toEqual([]);
    act(() => {
      root.render(<Probe userId={1} needed />);
    });
    expect(seen).toEqual([]);
  });
});
