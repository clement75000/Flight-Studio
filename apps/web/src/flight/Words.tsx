import { useState } from 'react';
import { copyText } from '../shared/copy';
import { Key, Trouble } from '../shared/ui';

/** Words to search with, each with a key to take it along. */
export function Words({ words }: { words: readonly string[] }) {
  const [copied, setCopied] = useState('');
  const [failed, setFailed] = useState(false);
  return (
    <>
      <ul className="words">
        {words.map((w) => (
          <li key={w}>
            <span className="grow wrap">{w}</span>
            <Key
              icon={copied === w ? 'check' : 'copy'}
              aria-label={`Copy “${w}”`}
              onClick={() => {
                copyText(w).then(
                  () => {
                    setCopied(w);
                    setFailed(false);
                  },
                  () => {
                    setFailed(true);
                  },
                );
              }}
            >
              {copied === w ? 'Copied' : 'Copy'}
            </Key>
          </li>
        ))}
      </ul>
      {failed && (
        <Trouble>This browser did not let the page copy. Select the words and copy them.</Trouble>
      )}
    </>
  );
}
