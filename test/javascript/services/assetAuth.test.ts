import { assetAuthService } from "@/lib/services/assetAuth";

const mockFetch = (status: number) => {
  global.fetch = jest.fn().mockResolvedValue({
    status,
    ok: status >= 200 && status < 300,
  });
};

describe("assetAuthService.issueAssetCookie", () => {
  it("resolves to true when the server issues the CDN cookie", async () => {
    mockFetch(200);
    await expect(assetAuthService.issueAssetCookie()).resolves.toBe(true);
  });

  it("resolves to false when the server has no assets CDN (204)", async () => {
    mockFetch(204);
    await expect(assetAuthService.issueAssetCookie()).resolves.toBe(false);
  });

  it("rejects on a server error", async () => {
    mockFetch(500);
    await expect(assetAuthService.issueAssetCookie()).rejects.toThrow("500");
  });
});
