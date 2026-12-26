/** Copies text. A page opened over the network is not encrypted, and browsers keep the clipboard from it: the old way works. */
export async function copyText(text: string): Promise<void> {
  // Typed as always there, which is only so on this computer or over https.
  const board = navigator.clipboard as Clipboard | undefined;
  if (board) {
    await board.writeText(text);
    return;
  }
  const before = document.activeElement;
  const box = document.createElement('textarea');
  box.value = text;
  box.readOnly = true; // no keyboard on a phone
  box.className = 'only-spoken';
  document.body.append(box);
  box.select();
  // Deprecated, but nothing else copies without https.
  const done = document.execCommand('copy');
  box.remove();
  if (before instanceof HTMLElement) before.focus();
  if (!done) throw new Error('Not copied');
}
