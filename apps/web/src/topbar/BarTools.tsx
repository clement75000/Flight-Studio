import { ClaudeKey } from '../chat/ClaudeKey';
import { ConnectionButton } from './ConnectionButton';
import { FullScreenButton } from './FullScreenButton';

/** The right end of the top bar. More buttons can be added: each is one `bar-key`, with an icon that stands alone. */
export const BarTools = () => (
  <div className="bar-tools">
    <ClaudeKey />
    <ConnectionButton />
    <FullScreenButton />
  </div>
);
