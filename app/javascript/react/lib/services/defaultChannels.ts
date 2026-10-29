import api from "../api";
import { DefaultChannel } from "../../types";

// Default channels of the current organization (PCORE-247), owners only:
// public channels every new member joins besides General
export const defaultChannelsService = {
  list: () =>
    api.get<{ success: true; channels: DefaultChannel[] }>(
      "/api/v1/default_channels"
    ),

  update: (id: number, isDefault: boolean) =>
    api.patch<{ success: true; channel: DefaultChannel }>(
      `/api/v1/default_channels/${id}`,
      { default: isDefault }
    ),
};
