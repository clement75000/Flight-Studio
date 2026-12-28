import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brandSchema, SHORT_MARK } from '@flight-studio/core';
import { BUSY } from './bookends';
import { encode, script, scriptEnv, type Step, type Tools } from './prepare';
import { run } from './run';

/** The two pages laid over a Short: the skill's `bookends.mjs` draws only wide ones. */

/** What the end screen says, from top to bottom. */
export interface EndWords {
  readonly name: string;
  readonly tagline: readonly string[];
  readonly button: string;
  readonly under: string;
  readonly small: string;
}
/** A product of the skill, or a mark of our own. Colours as the skill writes them: 0xRRGGBB. */
export interface Brand {
  readonly logo: string;
  readonly accent: string;
  readonly frame: string;
  readonly button: string;
  readonly sea: readonly [string, string];
}
/** The brand in a folder with a `brand.json`. */
export function readBrand(folder: string): Brand {
  const b = brandSchema.parse(JSON.parse(readFileSync(join(folder, 'brand.json'), 'utf8')));
  return {
    ...{ logo: join(folder, b.logo), accent: b.accent, frame: b.frame },
    ...{ button: b.button ?? b.accent, sea: b.sea ?? ['0x16528F', '0x0E386A'] },
  };
}
export const canDrawPages = (skills: string): boolean =>
  existsSync(join(skills, 'studio', 'scripts', 'graphic.mjs'));

const css = (c: string) => `#${c.slice(2)}`;
const html = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const page = (body: string) =>
  `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:1080px;height:1920px;overflow:hidden;background:transparent;color:#fff;font-family:'Segoe UI',sans-serif}*{box-sizing:border-box}.a{position:absolute;left:0;width:1080px;text-align:center}.b{font-family:'Segoe UI Black','Segoe UI',sans-serif;font-weight:900}</style>${body}`;
/** "REMOTE" in white and "COCKPIT" in the colour of the brand. */
const named = (name: string, accent: string) => {
  const [first = '', ...rest] = name.toUpperCase().split(' ');
  return `${html(first)} <span style="color:${css(accent)}">${html(rest.join(' '))}</span>`;
};
/** On the first shot: one line above its title, below what the phone's own bar covers. */
export const markPage = (b: Brand, name: string): string =>
  page(
    `<div class="a" style="top:0;height:420px;background:linear-gradient(rgba(6,14,28,.6),transparent)"></div><div class="a" style="top:134px;display:flex;justify-content:center;align-items:center;gap:20px"><img src="${pathToFileURL(b.logo).href}" style="width:76px"><span class="b" style="font-size:42px;letter-spacing:2px">${named(name, b.accent)}</span></div>`,
  );
/** Round the last shot, which `short.mjs` shows from 656 to 1264 when the whole picture is asked for. */
export function endPage(b: Brand, w: EndWords): string {
  const size = Math.min(92, Math.floor(1500 / w.name.length));
  return page(
    `<div class="a" style="inset:0;background:radial-gradient(1100px 1500px at 50% 50%,${css(b.sea[0])},${css(b.sea[1])} 45%,#0a1f39 80%,#0C1013);clip-path:path(evenodd,'M0,0H1080V1920H0ZM40,676H1040V1244H40Z')"></div>
<div class="a" style="left:34px;top:670px;width:1012px;height:580px;border:6px solid ${css(b.frame)}"></div>
<div class="a" style="top:150px"><img src="${pathToFileURL(b.logo).href}" style="width:170px"></div>
<div class="a b" style="top:336px;font-size:${size}px;line-height:100px;white-space:nowrap">${named(w.name, b.accent)}</div>
<div class="a" style="top:462px;padding:0 60px;font-size:44px;font-weight:600;line-height:58px">${w.tagline.map(html).join('<br>')}</div>
<div class="a" style="top:1300px"><span style="display:inline-block;background:${css(b.button)};color:${b.button === b.accent ? '#0C1013' : '#fff'};border-radius:16px;padding:20px 40px 24px;font-size:46px;font-weight:700">${html(w.button)}</span></div>
<div class="a" style="top:1430px;font-size:40px;font-weight:600;line-height:54px">${html(w.under)}</div>
<div class="a" style="top:1505px;font-size:26px;color:#cfe0f2">${html(w.small)}</div>`,
  );
}

/** Lays the logo over the start of a finished Short, and the end screen over its last clip, from `endsAt`. */
export async function brandShort(
  t: Tools,
  picture: string,
  brand: Brand,
  o: { readonly mark: string; readonly end: EndWords; readonly endsAt: number },
  step: Step,
): Promise<void> {
  step.say('Drawing the end screen', null);
  const work = mkdtempSync(join(tmpdir(), 'flight-studio-'));
  const made = join(dirname(picture), 'short-branded.mp4');
  const still = async (name: string, text: string) => {
    const from = join(work, `${name}.html`);
    const to = join(work, `${name}.png`);
    writeFileSync(from, text);
    const draw = () =>
      run(process.execPath, [script(t, 'graphic.mjs'), from, to, '--size', '1080x1920'], {
        env: {
          ...scriptEnv(t, false),
          PATH: `${dirname(t.ffmpeg)}${delimiter}${process.env['PATH'] ?? ''}`,
        },
        ...{ cwd: work, signal: step.signal },
      });
    await draw().catch((e: unknown) => {
      if (step.signal.aborted || !BUSY.test(String(e))) throw e;
      return draw();
    });
    return to;
  };
  try {
    const pages = [
      ...(o.mark ? [await still('mark', markPage(brand, o.mark))] : []),
      await still('end', endPage(brand, o.end)),
    ];
    const at = o.endsAt.toFixed(3);
    const end = `[${pages.length}:v]format=rgba,fade=in:st=${at}:d=0.3:alpha=1[end]`;
    const mark = `[1:v]format=rgba,fade=out:st=${SHORT_MARK - 0.25}:d=0.25:alpha=1[mark];[0:v][mark]overlay=0:0:shortest=1:enable='lt(t,${SHORT_MARK})'[first];`;
    await run(
      t.ffmpeg,
      [
        ...['-v', 'error', '-y', '-i', picture],
        ...pages.flatMap((p) => ['-loop', '1', '-framerate', '30', '-i', p]),
        '-filter_complex',
        `${o.mark ? mark : ''}${end};[${o.mark ? 'first' : '0:v'}][end]overlay=0:0:shortest=1:enable='gte(t,${at})',format=yuv420p[v]`,
        ...['-map', '[v]', '-map', '0:a?', ...encode(t, 17), '-r', '30', '-c:a', 'copy', made],
      ],
      { signal: step.signal },
    );
    renameSync(made, picture);
  } finally {
    rmSync(made, { force: true });
    rmSync(work, { recursive: true, force: true });
  }
}
