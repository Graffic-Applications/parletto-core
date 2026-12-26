/**
 * Copies text to the clipboard. Android's WebView (the native app) denies
 * navigator.clipboard.writeText, so this falls back to a selected textarea
 * and execCommand("copy"), which it allows. The textarea goes inside the
 * open dialog, if any: a Radix dialog takes focus back from outside it.
 * Rejects when neither copies.
 */
export async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch (error) {
    if (!copyWithSelection(text)) throw error;
  }
}

function copyWithSelection(text: string): boolean {
  if (typeof document.execCommand !== "function") return false;
  const active = document.activeElement;
  const host = active?.closest("[role='dialog']") ?? document.body;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.readOnly = true;
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.top = "0";
  host.appendChild(textarea);
  textarea.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  textarea.remove();
  if (active instanceof HTMLElement) active.focus({ preventScroll: true });
  return copied;
}
