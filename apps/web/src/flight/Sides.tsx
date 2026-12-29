import type { Side } from './review';

/** What there is, and what Claude's changes would make of it. */
export function Sides({
  label,
  side,
  change,
}: {
  label: string;
  side: Side;
  change: (to: Side) => void;
}) {
  return (
    <div className="tabs sides" role="group" aria-label={label}>
      <button
        type="button"
        aria-pressed={side === 'before'}
        onClick={() => {
          change('before');
        }}
      >
        Before
      </button>
      <button
        type="button"
        className="yellow"
        aria-pressed={side === 'after'}
        onClick={() => {
          change('after');
        }}
      >
        After
      </button>
    </div>
  );
}
