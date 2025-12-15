// Shared type declarations for Trix editor and Stimulus

declare global {
  interface Window {
    Stimulus?: {
      load?: (element?: Element) => void;
      start?: () => void;
    };
  }
}

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "trix-editor": React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          input?: string;
          placeholder?: string;
        },
        HTMLElement
      >;
    }
  }
}

export interface TrixEditorElement extends HTMLElement {
  editor?: {
    getDocument: () => any;
    getSelectedRange: () => [number, number];
    setSelectedRange: (range: [number, number]) => void;
    insertString: (string: string) => void;
    insertAttachment: (attachment: any) => void;
    loadHTML: (html: string) => void;
  };
}

