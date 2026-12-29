import type { FlightView, Kit } from './api';
import type { HighlightView } from './highlight';
import { FILM, videoOf, type Posted } from './posted';
import type { ShortsView } from './shorts';

/** What every video of a flight goes through, in this order. The footage comes before, once for all of them. */
export const STEPS = ['cut', 'video', 'kit', 'posted'] as const;
export type Step = (typeof STEPS)[number];
/** `old`: made, and something it was made of has changed since. */
export type StepState = 'done' | 'old' | 'todo';

/** One video of a flight, and how far it is. */
export interface Branch {
  /** As in `Kit.posted`. */
  readonly of: string;
  readonly kind: 'film' | 'highlight' | 'short' | 'other';
  /** `Short 2` */
  readonly name: string;
  /** The words a Short goes by; empty for what has none of its own. */
  readonly title: string;
  readonly steps: Readonly<Record<Step, StepState>>;
  readonly posted: Posted | null;
  /** Its texts in the kit, by their file; null when there are none. */
  readonly text: string | null;
}
export interface FlightProgress {
  readonly branches: readonly Branch[];
  /** What a flight can have and this one doesn't. Nobody has to make them. */
  readonly without: readonly ('highlight' | 'shorts')[];
}

export interface ProgressOf {
  readonly v: Pick<FlightView, 'cut' | 'films'>;
  readonly kit: Pick<Kit, 'pieces' | 'videos' | 'posted' | 'stale'>;
  readonly highlight: Pick<HighlightView, 'highlight' | 'file' | 'current'>;
  readonly shorts: Pick<ShortsView, 'shorts'> & {
    readonly views: readonly Pick<ShortsView['views'][number], 'id' | 'file' | 'current'>[];
  };
}

const made = (x: { file: string | null; current: boolean } | undefined): StepState =>
  !x?.file ? 'todo' : x.current ? 'done' : 'old';

export function progressOf({ v, kit, highlight, shorts }: ProgressOf): FlightProgress {
  const branch = (
    b: Pick<Branch, 'of' | 'kind' | 'name' | 'text'> & { title?: string },
    steps: Omit<Branch['steps'], 'posted'>,
  ): Branch => {
    const posted = kit.posted[b.of] ?? null;
    return {
      ...{ title: '', ...b, posted },
      // Posted is posted: what is changed afterwards leaves nothing to do.
      steps: posted
        ? { cut: 'done', video: 'done', kit: 'done', posted: 'done' }
        : { ...steps, posted: 'todo' },
    };
  };
  const [film] = v.films;
  const [first] = kit.pieces;
  /** Where one that the app made is in the kit. */
  const inKit = (of: string): { text: string | null; kit: StepState } => {
    const x = kit.videos.find((k) => k.of === of);
    const text = x?.text ?? null;
    return { text, kit: !text ? 'todo' : x?.state === 'changed' ? 'old' : 'done' };
  };
  const own = (
    b: Pick<Branch, 'of' | 'kind' | 'name'> & { title?: string },
    video: StepState,
  ): Branch => {
    const { text, kit: there } = inKit(b.of);
    return branch({ ...b, text }, { cut: 'done', video, kit: there });
  };
  // A kit made elsewhere has videos the app didn't make. Texts without a video are for another site.
  const others = kit.pieces.filter((p) => p.video && videoOf(kit, p.file) === p.file);
  const has = (start: string) => others.some((p) => p.file.startsWith(start));
  return {
    branches: [
      branch(
        { of: FILM, kind: 'film', name: 'Film', text: first?.file ?? null },
        {
          cut: v.cut || film ? 'done' : 'todo',
          // Without a cut of its own there is nothing it could be behind.
          video: !film ? 'todo' : v.cut && !film.current ? 'old' : 'done',
          kit: !first ? 'todo' : kit.stale ? 'old' : 'done',
        },
      ),
      ...(highlight.highlight
        ? [own({ of: 'highlight', kind: 'highlight', name: 'Highlight' }, made(highlight))]
        : []),
      ...shorts.shorts.list.map((s) =>
        own(
          { of: s.id, kind: 'short', name: `Short ${s.id}`, title: s.name },
          made(shorts.views.find((x) => x.id === s.id)),
        ),
      ),
      ...others.map((p) =>
        branch(
          {
            ...{ of: p.file, kind: 'other', text: p.file },
            name: p.file.startsWith('short-')
              ? 'Short'
              : p.file.startsWith('highlight-')
                ? 'Highlight'
                : 'Video',
            title: p.title.replace(
              /^(?:youtube(?:\s+(?:short|highlight))?|short|highlight):\s*/i,
              '',
            ),
          },
          { cut: 'done', video: 'done', kit: 'done' },
        ),
      ),
    ],
    without: [
      ...(highlight.highlight || has('highlight-') ? [] : (['highlight'] as const)),
      ...(shorts.shorts.list.length || has('short-') ? [] : (['shorts'] as const)),
    ],
  };
}

/** The first step that is not done; null for a video that is posted. */
export const stepOf = (b: Branch): Step | null => STEPS.find((s) => b.steps[s] !== 'done') ?? null;

/** Whether it is a video to post, and not only an idea for one. The film always is. */
export const isVideo = (b: Branch): boolean => b.kind === 'film' || b.steps.video !== 'todo';
/** How many of its videos are posted. A Short that nobody made a video of is not waited for. */
export function postedOf({ branches }: FlightProgress): { posted: number; of: number } {
  const videos = branches.filter(isVideo);
  return { posted: videos.filter((b) => b.posted).length, of: videos.length };
}

export interface NextStep {
  readonly text: string;
  /** The page of the flight where it is done. */
  readonly page: string;
}
/** What to do next for a video, in a few words. */
export function nextStep(b: Branch, all: FlightProgress): NextStep | null {
  const step = stepOf(b);
  if (!step) return null;
  const again = b.steps[step] === 'old';
  const film = b.kind === 'film';
  if (step === 'cut') return { text: 'Make a first cut', page: '' };
  if (step === 'video')
    return film
      ? { text: again ? 'Render it again' : 'Render the film', page: '/publish' }
      : {
          text: again ? 'Make the video again' : 'Make the video',
          page: b.kind === 'highlight' ? '/shorts?part=highlight' : '/shorts',
        };
  if (step === 'kit') {
    const filmed = all.branches.find((x) => x.kind === 'film')?.steps.video;
    if (film)
      return { text: again ? 'Make the kit again' : 'Make the publish kit', page: '/publish' };
    if (filmed === 'todo') return { text: 'Render the film first', page: '/publish' };
    return { text: again ? 'Add the new video to the kit' : 'Add it to the kit', page: '/publish' };
  }
  return {
    text: 'Post it',
    page: `/publish${!film && b.text ? `?post=${encodeURIComponent(b.text)}` : ''}`,
  };
}
