import { useTextSize } from "../../lib/hooks/useTextSize";

// Text size for the whole app: keeps data-text-size on <html> in step with
// the setting, also when another tab changes it. The layout's inline script
// set it before first paint.
export const TextSize = () => {
  useTextSize();
  return null;
};
