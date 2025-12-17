import type { TrixEditor } from "../types/trix";

/**
 * Handles Shift+Enter keypress in Trix editor when cursor is in a list.
 * When Shift+Enter is pressed inside a bulleted or numbered list,
 * it creates a new list item instead of just inserting a newline.
 *
 * @param editor - The Trix editor instance
 * @returns true if the event was handled, false otherwise
 */
export function handleShiftEnterInList(editor: TrixEditor | null): boolean {
  if (!editor) return false;

  try {
    // Use the Trix API to check if we are in a list
    const isBulleted = editor.attributeIsActive?.("bullet");
    const isNumbered = editor.attributeIsActive?.("number");

    if (isBulleted || isNumbered) {
      // Use the Trix API to insert a new block.
      // Trix understands that a new block in a list
      // context should be a new list item (<li>).
      editor.insertLineBreak();
      return true;
    }

    return false;
  } catch (error) {
    console.error("[trixListHandler] Error:", error);
    return false;
  }
}
