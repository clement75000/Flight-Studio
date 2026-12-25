import { isOn, useDo, useJob } from '../shared/api';
import { errorText, Key, Trouble } from '../shared/ui';
import { space } from './words';

/** Said wherever a flight can't be edited because its editing files were removed. */
export function MakeAgain({ id, bytes }: { id: string; bytes: number }) {
  const make = useDo(id);
  if (isOn(useJob(id, 'prepare'))) return null;
  return (
    <div className="verdict">
      <p>
        <strong>Its editing files were removed.</strong> Everything else is still here. Making them
        again takes a few minutes and about {space(bytes)}.
      </p>
      <Key
        disabled={make.isPending}
        onClick={() => {
          make.mutate({ kind: 'prepare' });
        }}
      >
        Make them again
      </Key>
      {make.error && <Trouble>{errorText(make.error)}</Trouble>}
    </div>
  );
}
