/** What the tab with a kit's texts is called: by what is on it, while that is short enough to read at once. */
export function textsName(labels: readonly string[]): string {
  const [a, b] = labels.map((x) => x.replace(/\s*\(.*\)\s*$/, ''));
  const name = b === undefined ? (a ?? '') : `${a} and ${b.charAt(0).toLowerCase()}${b.slice(1)}`;
  return labels.length <= 2 && name && name.length <= 32 ? name : 'Texts';
}
