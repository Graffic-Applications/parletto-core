// Utility function to handle Shift+Enter in Trix lists
// When Shift+Enter is pressed inside a bulleted or numbered list,
// it creates a new list item instead of just inserting a newline

/**
 * Handles Shift+Enter keypress in Trix editor when cursor is in a list
 * @param {Trix.Editor} editor - The Trix editor instance
 * @returns {boolean} - Returns true if the event was handled, false otherwise
 */
export function handleShiftEnterInList(editor) {
  if (!editor) return false;

  try {
    // 1. Use the Trix API to check if we are in a list
    const isBulleted = editor.attributeIsActive("bullet");
    const isNumbered = editor.attributeIsActive("number");

    if (isBulleted || isNumbered) {
      // 2. Use the Trix API to insert a new block.
      // Trix understands that a new block in a list
      // context should be a new list item (<li>).
      editor.insertLineBreak();
      return true; // We handled the event
    }

    // Not in a list, so don't do anything
    return false;
  } catch (error) {
    console.error("[trix_list_handler] Error:", error);
    return false;
  }
}
