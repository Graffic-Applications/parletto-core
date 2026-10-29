/**
 * PCORE-253: Settings → Notifications lists the user's keywords, adds one
 * (showing the server's reason when refused), removes one, stops at 20, and
 * keeps the signed-in user's list in step for highlighting.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider, useAuth } from "../../../app/javascript/react/contexts/AuthContext";
import { NotificationKeywordsSection } from "../../../app/javascript/react/components/forms/NotificationKeywordsSection";
import { usersService } from "../../../app/javascript/react/lib/services/users";
import { notificationKeywordsService } from "../../../app/javascript/react/lib/services/notificationKeywords";
import { ApiError } from "../../../app/javascript/react/lib/api";

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { current: jest.fn(), update: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/notificationKeywords", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/services/notificationKeywords"),
  notificationKeywordsService: { list: jest.fn(), create: jest.fn(), destroy: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/assetAuth", () => ({
  assetAuthService: { issueAssetCookie: jest.fn().mockResolvedValue(false) },
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const me = {
  id: 1,
  name: "Me",
  email: "me@example.com",
  notification_keywords: ["kim"],
  created_at: "2026-10-29T10:00:00Z",
  updated_at: "2026-10-29T10:00:00Z",
};

const list = notificationKeywordsService.list as jest.Mock;
const create = notificationKeywordsService.create as jest.Mock;
const destroy = notificationKeywordsService.destroy as jest.Mock;

let container: HTMLDivElement;
let root: Root;
let userKeywords: string[] | undefined;

const UserKeywords = () => {
  userKeywords = useAuth().user?.notification_keywords;
  return null;
};

const render = async () => {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <AuthProvider>
          <NotificationKeywordsSection />
          <UserKeywords />
        </AuthProvider>
      </MemoryRouter>
    );
  });
};

const input = () => container.querySelector("#notification_keyword") as HTMLInputElement;
const addButton = () =>
  Array.from(container.querySelectorAll("button")).find(
    (b) => b.textContent === "Add keyword"
  ) as HTMLButtonElement;
const listed = () =>
  Array.from(container.querySelectorAll("ul[aria-label='Your keywords'] li span")).map(
    (span) => span.textContent
  );

const type = async (value: string) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const submit = () =>
  act(async () => {
    input().form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

beforeEach(() => {
  (usersService.current as jest.Mock).mockResolvedValue({ user: me });
  list.mockReset();
  create.mockReset();
  destroy.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("explains keywords and lists the user's", async () => {
  list.mockResolvedValue({ notification_keywords: [{ id: 1, keyword: "kim" }] });
  await render();

  expect(container.textContent).toContain(
    "Messages with these words notify you like an @mention"
  );
  expect(listed()).toEqual(["kim"]);
  expect(container.textContent).toContain("1 of 20 keywords");
});

it("adds a keyword and keeps the signed-in user's list in step", async () => {
  list.mockResolvedValue({ notification_keywords: [{ id: 1, keyword: "kim" }] });
  create.mockResolvedValue({ notification_keyword: { id: 2, keyword: "deploy" } });
  await render();

  await type("  Deploy ");
  await submit();

  expect(create).toHaveBeenCalledWith("Deploy");
  expect(listed()).toEqual(["deploy", "kim"]);
  expect(input().value).toBe("");
  expect(userKeywords).toEqual(["deploy", "kim"]);
});

it("shows why a keyword was refused", async () => {
  list.mockResolvedValue({ notification_keywords: [{ id: 1, keyword: "kim" }] });
  create.mockRejectedValue(new ApiError("Unprocessable", 422, { errors: ["Keyword has already been taken"] }));
  await render();

  await type("Kim");
  await submit();

  expect(container.querySelector("[role='alert']")?.textContent).toBe(
    "Keyword has already been taken"
  );
  expect(input().getAttribute("aria-invalid")).toBe("true");
});

it("removes a keyword", async () => {
  list.mockResolvedValue({
    notification_keywords: [
      { id: 1, keyword: "deploy" },
      { id: 2, keyword: "kim" },
    ],
  });
  destroy.mockResolvedValue({ success: true });
  await render();

  await act(async () =>
    (container.querySelector("button[aria-label='Remove keyword deploy']") as HTMLButtonElement).click()
  );

  expect(destroy).toHaveBeenCalledWith(1);
  expect(listed()).toEqual(["kim"]);
  expect(userKeywords).toEqual(["kim"]);
});

it("stops adding at 20 keywords", async () => {
  list.mockResolvedValue({
    notification_keywords: Array.from({ length: 20 }, (_, i) => ({ id: i + 1, keyword: `word${i}` })),
  });
  await render();

  expect(input().disabled).toBe(true);
  expect(addButton().disabled).toBe(true);
  expect(container.textContent).toContain("You have the most keywords you can add (20)");
});
