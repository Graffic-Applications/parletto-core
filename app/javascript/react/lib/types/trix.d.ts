// Shared type declarations for Trix editor and Stimulus

declare global {
  interface Window {
    Stimulus?: {
      load?: (element?: Element) => void;
      start?: () => void;
    };
    Trix?: any;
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

export interface TrixDocument {
  toString(): string;
  getLength?(): number;
}

export interface TrixEditor {
  getDocument(): TrixDocument;
  getSelectedRange(): [number, number];
  setSelectedRange(range: [number, number]): void;
  insertString(value: string): void;
  insertAttachment(attachment: any): void;
  insertHTML?(html: string): void;
  insertLineBreak(): void;
  loadHTML(html: string): void;
  attributeIsActive?(attribute: string): boolean;
  activateAttribute?(attribute: string, value?: any): void;
  deactivateAttribute?(attribute: string): void;
}

export interface TrixEditorElement extends HTMLElement {
  editor?: TrixEditor;
}
