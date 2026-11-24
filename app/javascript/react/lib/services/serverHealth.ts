import api from "../api";
import { ServerHealth } from "../../types";

// parletto:doctor's checks, server admins only. refresh asks GitHub for the
// latest release again instead of using the hour-old answer.
export const serverHealthService = {
  get: (refresh = false) =>
    api.get<ServerHealth>(
      refresh ? "/api/v1/server_health?refresh=1" : "/api/v1/server_health"
    ),
};
