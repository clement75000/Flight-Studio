import type { ReactNode } from 'react';
import { TabPanel, Tabs, useTab } from '../shared/Tabs';
import { Key } from '../shared/ui';
import { useWidth } from '../shared/use-media';
import { useEditor } from './editor';

/** From here on the list and what is said about a clip each have a column of their own. */
const BOTH = 680;

/** Which of the two is on show where only one fits. */
export const useSideTab = () => useTab(['clips', 'clip']);

/** Beside the picture: every clip, and everything about the chosen one. Side by side, or as two tabs. */
export function Side({
  list,
  count,
  fields,
  needs,
}: {
  list: ReactNode;
  count: number;
  /** Null while the film on the picture can't be edited. */
  fields: ReactNode;
  /** Something about the chosen clip has to be mended. */
  needs: boolean;
}) {
  const [box, width] = useWidth();
  const [part, open] = useSideTab();
  const setMore = useEditor((s) => s.setMore);
  const both = width >= BOTH;
  return (
    <div className={`side ${both && fields ? 'both' : ''}`} ref={box}>
      {both || !fields ? (
        <>
          {list}
          {fields && <div className="clip-fields">{fields}</div>}
        </>
      ) : (
        <>
          <div className="side-head">
            <Tabs
              label="Beside the picture"
              stays="no"
              open={part}
              onOpen={open}
              tabs={[
                { id: 'clips', name: `Clips ${count}`, icon: 'list' },
                {
                  id: 'clip',
                  name: 'Edit clip',
                  icon: 'pen',
                  needs: needs && 'the chosen clip has a problem',
                },
              ]}
            />
            <Key
              look="quiet"
              aria-label="Hide the clips"
              onClick={() => {
                setMore(false);
              }}
            >
              Hide
            </Key>
          </div>
          {part === 'clips' ? (
            <TabPanel id="clips" className="side-part">
              {list}
            </TabPanel>
          ) : (
            <TabPanel id="clip" className="side-part clip-fields">
              {fields}
            </TabPanel>
          )}
        </>
      )}
    </div>
  );
}
