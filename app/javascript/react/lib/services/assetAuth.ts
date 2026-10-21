import api from "../api";

export const assetAuthService = {
  /**
   * Ask the server for the assets CDN cookie.
   *
   * Resolves to false when the server has no assets CDN configured (204, e.g.
   * self-host on local disk): uploads are then served by the app itself and
   * there is no cookie to refresh.
   */
  issueAssetCookie: async (): Promise<boolean> => {
    const response = await api.request<Response>("/api/v1/auth/asset_token", {
      method: "POST",
      body: JSON.stringify({}),
      returnRawResponse: true,
    });

    if (response.status === 204) return false;
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return true;
  },
};
