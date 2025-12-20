import api from "../api";

export const assetAuthService = {
  issueAssetCookie: () =>
    api.post<{ success: true }>("/api/v1/auth/asset_token", {}),
};


