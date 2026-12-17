import api from "../api";
import { OrganizationAnalytics } from "../../types";

// The current organization's analytics, owners only
export const analyticsService = {
  get: () => api.get<OrganizationAnalytics>("/api/v1/organization/analytics"),
};
