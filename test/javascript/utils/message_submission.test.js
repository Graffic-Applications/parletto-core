import { trimTrixHtml, buildTrimmedSubmission } from "utils/message_submission";

describe("message_submission", () => {
  describe("trimTrixHtml", () => {
    test("should remove Trix HTML comments", () => {
      const html = "<div>Test<!--block--></div>";
      const result = trimTrixHtml(html);
      expect(result).not.toContain("<!--block-->");
    });

    test("should remove trailing <br> tags", () => {
      const html = "<div>Test<br></div>";
      const result = trimTrixHtml(html);
      expect(result).not.toContain("<br>");
    });

    test("should preserve content of <pre> and <code> blocks", () => {
      const html = "<div><pre>  code  \n  with  \n  spaces  </pre></div>";
      const result = trimTrixHtml(html);
      expect(result).toContain("  code  \n  with  \n  spaces  ");
    });

    test("should handle empty HTML", () => {
      const result = trimTrixHtml("");
      expect(result).toBe("");
    });

    test("should handle non-string input", () => {
      const result = trimTrixHtml(null);
      expect(result).toBe(null);
    });
  });

  describe("buildTrimmedSubmission", () => {
    test("should build FormData with trimmed content", () => {
      const form = document.createElement("form");
      const input = document.createElement("input");
      input.name = "message[content]";
      input.value = "  test content  ";
      form.appendChild(input);

      const result = buildTrimmedSubmission({ form, contentElement: null });

      expect(result.content).toBe("test content");
      expect(result.formData.get("message[content]")).toBe("test content");
      expect(result.isBlank).toBe(false);
    });

    test("should detect blank content", () => {
      const form = document.createElement("form");
      const input = document.createElement("input");
      input.name = "message[content]";
      input.value = "   ";
      form.appendChild(input);

      const result = buildTrimmedSubmission({ form, contentElement: null });

      expect(result.isBlank).toBe(true);
    });

    test("should detect attachments", () => {
      const form = document.createElement("form");
      const input = document.createElement("input");
      input.name = "message[content]";
      input.value = '<figure data-trix-attachment="{}"></figure>';
      form.appendChild(input);

      const result = buildTrimmedSubmission({ form, contentElement: null });

      expect(result.isBlank).toBe(false);
    });
  });
});

