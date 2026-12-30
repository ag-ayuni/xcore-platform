/**
 * A menu hangs on the right edge of its button. Where the button stands far to the left, the menu would leave the box
 * that holds it and be cut off: this moves it back in. Use it as the `ref` of the menu.
 */
export function keepInside(menu: HTMLElement | null) {
  const button = menu?.offsetParent;
  if (!menu || !button) return;
  let box: Element | null = button.parentElement;
  while (box && !/hidden|clip|auto|scroll/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
  const room = box ? Math.max(0, box.getBoundingClientRect().left) : 0;
  // the size before the opening animation, which starts smaller
  const left = button.getBoundingClientRect().right - menu.offsetWidth;
  if (left < room + 8) menu.style.right = `${Math.round(left - room - 8)}px`;
}
