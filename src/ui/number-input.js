import { groupTyped } from '../dash/portfolio.js';

// Money, prices and share counts: 1000 shows as 1.000 while it is typed. Not for percentages.
// Capture phase, so the field's own input handler already reads the dotted text.
export function groupWhileTyping(input) {
  let prev = '';
  input.addEventListener('beforeinput', () => { prev = input.value; });
  input.addEventListener('input', (e) => {
    const before = prev;
    prev = '';
    if (e.isComposing) return;
    const at = input.selectionStart ?? input.value.length;
    const { text, caret } = groupTyped(before, input.value, at);
    if (text === input.value) return;
    input.value = text;
    if (document.activeElement === input) input.setSelectionRange(caret, caret);
  }, true);
  return input;
}
