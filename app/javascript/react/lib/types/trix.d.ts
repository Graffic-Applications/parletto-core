// Shared type declarations for the Trix editor

export interface TrixAttachment {
  /** Matches the data-trix-id of the attachment's figure in the editor. */
  id?: number;
  file?: File | null;
  getAttributes(): Record<string, unknown>;
  setAttributes(attributes: Record<string, unknown>): void;
  remove(): void;
  setUploadProgress?(progress: number): void;
  /** True while a file attachment has no url/href yet (upload in flight). */
  isPending?(): boolean;
  /** The Trix attachment behind the editor's managed attachment. */
  attachment?: TrixAttachment;
  setPreviewURL?(url: string): void;
}

export interface TrixGlobal {
  config: {
    textAttributes: Record<string, unknown>;
  };
  Attachment?: new (attributes: Record<string, unknown>) => TrixAttachment;
}

declare global {
  interface Window {
    Trix?: TrixGlobal;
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
  getAttachments?(): TrixAttachment[];
  getAttachmentById?(id: number): TrixAttachment | undefined;
  getRangeOfAttachment?(attachment: TrixAttachment): [number, number] | undefined;
  getCommonAttributesAtRange?(range: [number, number]): Record<string, unknown>;
  /** Block index and offset inside the block of a document position. */
  locationFromPosition?(position: number): { index: number; offset: number };
  getBlockAtIndex?(index: number): { isEmpty(): boolean } | undefined;
}

export interface TrixEditor {
  getDocument(): TrixDocument;
  getSelectedRange(): [number, number];
  setSelectedRange(range: [number, number]): void;
  insertString(value: string): void;
  insertAttachment(attachment: TrixAttachment): void;
  insertFiles?(files: File[] | FileList): void;
  insertHTML?(html: string): void;
  insertLineBreak(): void;
  deleteInDirection?(direction: "forward" | "backward"): void;
  recordUndoEntry?(description: string): void;
  undo?(): void;
  loadHTML(html: string): void;
  attributeIsActive?(attribute: string): boolean;
  activateAttribute?(attribute: string, value?: unknown): void;
  deactivateAttribute?(attribute: string): void;
}

export interface TrixEditorElement extends HTMLElement {
  editor?: TrixEditor;
  /** Serialized HTML (mirrors the hidden input; excludes pending uploads). */
  value?: string;
}
