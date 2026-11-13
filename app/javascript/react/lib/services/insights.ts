import api from "../api";
import { Insights } from "../../types";

// The current organization's insights for the last 7 and 30 days,
// owners only
export const insightsService = {
  get: () => api.get<Insights>("/api/v1/insights"),
};
