import { isOn, useDo, useJob } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import { Usual } from '../usage/Usual';

const WORDS = {
  render: ['Render the film', 'Render again'],
  publish: ['Make the publish kit', 'Make the kit again'],
} as const;

/** Starts a render or a kit, and says so when it can't. */
export function DoKey({
  id,
  kind,
  again = false,
  add = false,
  main = false,
}: {
  id: string;
  kind: keyof typeof WORDS;
  again?: boolean;
  /** Only the videos that the kit doesn't have yet. */
  add?: boolean;
  main?: boolean;
}) {
  const act = useDo(id);
  const busy = isOn(useJob(id)) || act.isPending;
  return (
    <>
      <Key
        icon={kind === 'render' ? 'film' : 'upload'}
        {...(main ? { look: 'main' as const } : {})}
        disabled={busy}
        onClick={() => {
          act.mutate({ kind, add });
        }}
      >
        {add ? 'Add to the kit' : WORDS[kind][again ? 1 : 0]}
      </Key>
      {act.error && <Trouble>{errorText(act.error)}</Trouble>}
    </>
  );
}

/** What a kit costs: here, once it is known, and in general before. */
export const KitCost = () => (
  <Usual
    of={[{ kind: 'Publish kit' }]}
    first="This is Claude’s longest job: about 10 minutes, and $3 to $4 at API prices for a short film with Opus. A highlight and Shorts add to that. A smaller model, under Settings, costs less."
  />
);
