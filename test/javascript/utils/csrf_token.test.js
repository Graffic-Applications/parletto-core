import { getCSRFToken } from "utils/csrf_token";

describe("csrf_token", () => {
  describe("getCSRFToken", () => {
    test("should get CSRF token from meta tag", () => {
      // Create meta tag
      const meta = document.createElement("meta");
      meta.name = "csrf-token";
      meta.content = "test-token-123";
      document.head.appendChild(meta);

      const token = getCSRFToken();
      expect(token).toBe("test-token-123");

      // Cleanup
      document.head.removeChild(meta);
    });

    test("should return empty string if meta tag not found", () => {
      // Remove meta tag if it exists
      const existing = document.querySelector('meta[name="csrf-token"]');
      if (existing) {
        document.head.removeChild(existing);
      }

      const token = getCSRFToken();
      expect(token).toBe("");
    });
  });
});

