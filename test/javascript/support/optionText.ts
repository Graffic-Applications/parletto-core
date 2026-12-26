/**
 * A suggestion's text as a screen reader hears it: without the aria-hidden
 * avatar, whose initial would otherwise lead textContent ("BBen").
 */
export const optionText = (option: Element) => {
  const copy = option.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
  return copy.textContent;
};
