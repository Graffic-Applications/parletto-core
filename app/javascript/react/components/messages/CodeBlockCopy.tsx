import React from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Check, Copy } from "lucide-react";
import { copyToClipboard } from "../../lib/utils/clipboard";
import { codeBlockText } from "../../lib/utils/codeBlocks";

// How long the button says "Copied"
export const COPIED_MS = 1500;

export const CODE_BLOCK_ATTR = "data-code-block";

/**
 * The Copy button in a code block's top-right corner. CSS shows it while
 * the pointer is over the block or it has focus, and never on a touch
 * screen, where the long-press sheet has "Copy code" instead.
 */
export const CodeBlockCopyButton: React.FC<{ pre: HTMLElement }> = ({ pre }) => {
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async (e: React.MouseEvent) => {
    // Not a click on the message (image viewer, thread open)
    e.stopPropagation();
    try {
      await copyToClipboard(codeBlockText(pre));
      setCopied(true);
    } catch {
      toast.error("Couldn't copy the code");
    }
  };

  const Icon = copied ? Check : Copy;
  return (
    <button
      type="button"
      onClick={copy}
      className="code-block__copy inline-flex items-center gap-1 rounded border border-gray-200 bg-white py-1 px-1.5 text-xs text-gray-500 shadow-sm hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
      aria-label={copied ? "Copied" : "Copy code"}
    >
      <Icon className="w-4 h-4" aria-hidden="true" />
      <span aria-hidden="true">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
};

interface CodeBlock {
  host: HTMLElement;
  pre: HTMLElement;
}

/**
 * Puts a Copy button over each code block in a message's rendered HTML
 * (PCORE-908). Only the page changes: each <pre> goes in a wrapper beside a
 * host for the button, outside the <pre> so the button stays in the corner
 * while a long line scrolls. The stored HTML is untouched.
 */
export function useCodeBlockCopyButtons(
  containerRef: React.RefObject<HTMLElement | null>,
  contentHtml: string
): React.ReactNode {
  const [blocks, setBlocks] = React.useState<CodeBlock[]>([]);

  React.useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || !contentHtml.includes("<pre")) {
      setBlocks([]);
      return;
    }
    const found: CodeBlock[] = [];
    container.querySelectorAll<HTMLElement>("pre").forEach((pre) => {
      if (codeBlockText(pre).trim() === "") return;
      let wrapper = pre.parentElement;
      if (!wrapper?.hasAttribute(CODE_BLOCK_ATTR)) {
        wrapper = document.createElement("div");
        wrapper.setAttribute(CODE_BLOCK_ATTR, "");
        pre.before(wrapper);
        wrapper.appendChild(pre);
      }
      let host = wrapper.querySelector<HTMLElement>(":scope > [data-code-block-copy]");
      if (!host) {
        host = document.createElement("div");
        host.setAttribute("data-code-block-copy", "");
        wrapper.appendChild(host);
      }
      found.push({ host, pre });
    });
    setBlocks(found);
  }, [containerRef, contentHtml]);

  return blocks.map(({ host, pre }, index) =>
    createPortal(<CodeBlockCopyButton pre={pre} />, host, `code-${index}`)
  );
}
