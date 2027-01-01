import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { run } from './run';

const scripts = (skills: string) => join(skills, 'studio', 'scripts');
/** Whether the skills know the files that describe one video to post, `publish/<id>.json`. */
export const canDescribeVideos = (skills: string): boolean =>
  ['publish.mjs', 'publish-json.mjs'].every((f) => existsSync(join(scripts(skills), f)));

export interface KitText {
  readonly text: string;
  /** What such a text has in it. One without it was written by hand. */
  readonly mark: string;
}
/** The text to read and paste that the skill makes of each `<id>.json`, as `publish.mjs --write` would. */
export async function kitTexts(
  skills: string,
  videos: readonly { readonly id: string }[],
): Promise<KitText[]> {
  const module = pathToFileURL(join(scripts(skills), 'publish-json.mjs')).href;
  const code = `const m = await import(${JSON.stringify(module)}); let text = ''; for await (const d of process.stdin.setEncoding('utf8')) text += d; console.log('\\n' + JSON.stringify(JSON.parse(text).map((x) => ({ text: m.copyFile(x), mark: m.madeFrom(x.id) }))));`;
  const out = await run(process.execPath, ['--input-type=module', '-e', code], {
    input: JSON.stringify(videos),
  });
  return JSON.parse(out.trim().split('\n').at(-1) ?? '') as KitText[];
}
