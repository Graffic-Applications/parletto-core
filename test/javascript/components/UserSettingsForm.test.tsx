/**
 * Uploading a profile photo refreshes the current user. That must
 * not reset the unsaved edits to the rest of the About Me form.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserSettingsForm } from "../../../app/javascript/react/components/forms/UserSettingsForm";
import { usersService } from "../../../app/javascript/react/lib/services/users";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockServerUser = {
  id: 1,
  name: "Ana",
  email: "ana@example.com",
  description: "",
  show_link_previews: true,
  time_zone: "Europe/Berlin" as string | null,
  title: null as string | null,
  pronouns: null as string | null,
  display_name: null as string | null,
  photo_url: null as string | null,
  created_at: "2026-10-22T10:00:00Z",
  updated_at: "2026-10-22T10:00:00Z",
};

// Like the real AuthContext, refreshUser() replaces `user` with a fresh copy
// of the server's record.
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => {
  const { useState } = jest.requireActual("react");
  return {
    useAuth: () => {
      const [user, setUser] = useState({ ...mockServerUser });
      return {
        user,
        refreshUser: async () => setUser({ ...mockServerUser }),
      };
    },
  };
});

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { update: jest.fn(), uploadPhoto: jest.fn(), changePassword: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/sessions", () => ({
  sessionsService: { list: jest.fn().mockResolvedValue({ sessions: [] }) },
}));

// Never the host's zone
jest.mock("../../../app/javascript/react/lib/utils/localTime", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/utils/localTime"),
  browserTimeZone: () => "America/Sao_Paulo",
}));

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

// jsdom has no canvas: Save hands back a stand-in for the cropped square
const mockCropped = new File(["square"], "ana.png", { type: "image/png" });
jest.mock("../../../app/javascript/react/components/forms/PhotoCropDialog", () => ({
  PhotoCropDialog: ({
    file,
    onSave,
    onCancel,
  }: {
    file: File | null;
    onSave: (f: File) => void;
    onCancel: () => void;
  }) =>
    file && (
      <div data-testid="crop-dialog">
        <button type="button" onClick={() => onSave(mockCropped)}>
          Crop save
        </button>
        <button type="button" onClick={onCancel}>
          Crop cancel
        </button>
      </div>
    ),
}));

describe("UserSettingsForm", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    (usersService.update as jest.Mock).mockReset().mockResolvedValue({ success: true });
    (usersService.uploadPhoto as jest.Mock).mockReset().mockImplementation(async () => {
      mockServerUser.photo_url = "/photos/ana.png";
      return { success: true, photo_url: "/photos/ana.png" };
    });
    mockServerUser.photo_url = null;
    mockServerUser.time_zone = "Europe/Berlin";
    mockServerUser.title = null;
    mockServerUser.pronouns = null;
    mockServerUser.display_name = null;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const cropButton = (name: string) =>
    [...container.querySelectorAll("button")].find((b) => b.textContent === name)!;

  const pickPhoto = async (file: File) => {
    const photoInput = container.querySelector<HTMLInputElement>("#photo-upload")!;
    Object.defineProperty(photoInput, "files", { value: [file], configurable: true });
    await act(async () => {
      photoInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
  };

  it("uploads nothing when the crop is cancelled", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });

    await pickPhoto(new File(["png"], "ana.png", { type: "image/png" }));
    expect(container.querySelector("[data-testid=crop-dialog]")).not.toBeNull();
    await act(async () => {
      cropButton("Crop cancel").click();
    });

    expect(container.querySelector("[data-testid=crop-dialog]")).toBeNull();
    expect(usersService.uploadPhoto).not.toHaveBeenCalled();
    expect(container.querySelector("img[alt='Profile photo']")).toBeNull();
  });

  it("checks the type and size before opening the crop", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });

    await pickPhoto(new File(["txt"], "notes.txt", { type: "text/plain" }));
    expect(container.textContent).toContain("Please select an image file.");
    const big = new File(["x"], "big.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 6 * 1024 * 1024 });
    await pickPhoto(big);
    expect(container.textContent).toContain("File size must be less than 5MB.");
    expect(container.querySelector("[data-testid=crop-dialog]")).toBeNull();
  });

  it("keeps unsaved edits after a photo upload and saves them", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });

    const description = container.querySelector<HTMLTextAreaElement>("#user_description")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(description, "I write the docs");
      description.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const previews = container.querySelector<HTMLInputElement>("#user_show_link_previews")!;
    await act(async () => {
      previews.click();
    });
    expect(previews.checked).toBe(false);

    const photoInput = container.querySelector<HTMLInputElement>("#photo-upload")!;
    const file = new File(["png"], "ana.png", { type: "image/png" });
    Object.defineProperty(photoInput, "files", { value: [file] });
    await act(async () => {
      photoInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(usersService.uploadPhoto).not.toHaveBeenCalled();
    await act(async () => {
      cropButton("Crop save").click();
    });

    expect(usersService.uploadPhoto).toHaveBeenCalledWith(mockCropped);
    expect(container.querySelector("[data-testid=crop-dialog]")).toBeNull();
    expect(description.value).toBe("I write the docs");
    expect(previews.checked).toBe(false);

    await act(async () => {
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    expect(usersService.update).toHaveBeenCalledWith({
      name: "Ana",
      display_name: "",
      email: "ana@example.com",
      description: "I write the docs",
      title: "",
      pronouns: "",
      show_link_previews: false,
      time_zone: "Europe/Berlin",
    });
  });

  it("shows the saved title and pronouns and saves them trimmed, empty to clear", async () => {
    mockServerUser.title = "Designer";
    mockServerUser.pronouns = "she/her";
    await act(async () => {
      root.render(
        <MemoryRouter>
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });

    const title = container.querySelector<HTMLInputElement>("#user_title")!;
    const pronouns = container.querySelector<HTMLInputElement>("#user_pronouns")!;
    expect(title.value).toBe("Designer");
    expect(pronouns.value).toBe("she/her");
    expect(title.maxLength).toBe(80);
    expect(pronouns.maxLength).toBe(30);
    expect(container.textContent).toContain(
      "Teammates see your title and pronouns next to your name.",
    );

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(title, "  Backend engineer ");
      title.dispatchEvent(new Event("input", { bubbles: true }));
      setter.call(pronouns, "  ");
      pronouns.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    expect(usersService.update).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Backend engineer", pronouns: "" }),
    );
  });

  it("shows the saved display name under the full name and saves it trimmed, empty to clear", async () => {
    mockServerUser.display_name = "Annie";
    await act(async () => {
      root.render(
        <MemoryRouter>
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });

    const label = (id: string) => container.querySelector(`label[for=${id}]`)!.textContent;
    expect(label("user_name")).toBe("Full name");
    expect(label("user_display_name")).toBe("Display name");
    const displayName = container.querySelector<HTMLInputElement>("#user_display_name")!;
    expect(displayName.value).toBe("Annie");
    expect(displayName.maxLength).toBe(50);
    expect(displayName.placeholder).toBe("Ana");
    expect(container.querySelector("#user_display_name_hint")!.textContent).toContain(
      "Shown next to your messages",
    );

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const submit = async () => {
      await act(async () => {
        container.querySelector("form")!.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      });
    };
    await act(async () => {
      setter.call(displayName, "  Ana B ");
      displayName.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await submit();
    expect(usersService.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: "Ana", display_name: "Ana B" }),
    );

    await act(async () => {
      setter.call(displayName, " ");
      displayName.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await submit();
    expect(usersService.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ display_name: "" }),
    );
  });

  it("shows a too-long display name error under its field, not the full name's", async () => {
    (usersService.update as jest.Mock).mockRejectedValue({
      data: { errors: ["Display name is too long (maximum is 50 characters)"] },
    });
    await act(async () => {
      root.render(
        <MemoryRouter>
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    const field = container.querySelector("#user_display_name")!.parentElement!;
    expect(field.textContent).toContain("Display name is too long (maximum is 50 characters)");
    const nameField = container.querySelector("#user_name")!.parentElement!;
    expect(nameField.textContent).not.toContain("too long");
  });

  it("shows a too-long title error under the title field", async () => {
    (usersService.update as jest.Mock).mockRejectedValue({
      data: { errors: ["Title is too long (maximum is 80 characters)"] },
    });
    await act(async () => {
      root.render(
        <MemoryRouter>
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    const field = container.querySelector("#user_title")!.parentElement!;
    expect(field.textContent).toContain("Title is too long (maximum is 80 characters)");
  });

  it("picks the browser's time zone until one is saved, and saves the chosen one", async () => {
    mockServerUser.time_zone = null;
    await act(async () => {
      root.render(
        <MemoryRouter>
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });

    const select = container.querySelector<HTMLSelectElement>("#user_time_zone")!;
    expect(select.value).toBe("America/Sao_Paulo");
    expect(container.textContent).toContain(
      "Teammates see your local time when they hover over your name.",
    );
    const tokyo = Array.from(select.options).find((o) => o.value === "Asia/Tokyo")!;
    expect(tokyo.textContent).toBe("Asia/Tokyo");

    await act(async () => {
      select.value = "Asia/Tokyo";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    expect(usersService.update).toHaveBeenCalledWith(
      expect.objectContaining({ time_zone: "Asia/Tokyo" }),
    );
  });

  // An emptied description must be sent, not dropped from the payload.
  it("submits an empty description when the field is cleared", async () => {
    mockServerUser.description = "Old bio";
    try {
      await act(async () => {
        root.render(
          <MemoryRouter>
            <UserSettingsForm />
          </MemoryRouter>,
        );
      });

      const description = container.querySelector<HTMLTextAreaElement>("#user_description")!;
      expect(description.value).toBe("Old bio");
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
        setter.call(description, "   ");
        description.dispatchEvent(new Event("input", { bubbles: true }));
      });

      await act(async () => {
        container.querySelector("form")!.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      });

      const payload = (usersService.update as jest.Mock).mock.calls[0][0];
      expect(payload).toHaveProperty("description", "");
    } finally {
      mockServerUser.description = "";
    }
  });

  // An email change asks for the current password and shows the
  // server's refusal next to it.
  it("asks for the current password only when the email changes", async () => {
    (usersService.update as jest.Mock).mockRejectedValue({
      status: 422,
      data: { errors: ["Current password is incorrect"] },
    });
    await act(async () => {
      root.render(
        <MemoryRouter>
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector("#user_current_password")).toBeNull();

    const email = container.querySelector<HTMLInputElement>("#user_email")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(email, "ana@new.example.com");
      email.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const currentPassword = container.querySelector<HTMLInputElement>("#user_current_password")!;
    await act(async () => {
      setter.call(currentPassword, "wrong-password");
      currentPassword.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });

    expect(usersService.update).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ana@new.example.com", current_password: "wrong-password" }),
    );
    expect(currentPassword.parentElement!.textContent).toContain("Current password is incorrect");
  });

  // PCORE-940: Mod+Shift+Y opens "Set a status" with the caret in its text
  it("focuses the status text when opened with focusStatus, and not otherwise", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/user/settings/about#status"]}>
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });
    expect(document.activeElement).not.toBe(container.querySelector("#status_text"));
    act(() => root.unmount());

    root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter
          initialEntries={[{ pathname: "/user/settings/about", hash: "#status", state: { focusStatus: true } }]}
        >
          <UserSettingsForm />
        </MemoryRouter>,
      );
    });
    expect(document.activeElement).toBe(container.querySelector("#status_text"));
  });
});
