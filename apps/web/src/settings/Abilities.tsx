import type { Ability, Grant } from '@flight-studio/core';
import { Choice } from '../shared/Choice';
import { Fold } from '../shared/Fold';
import { Panel } from '../shared/ui';
import type { PartProps } from './parts';

const WHAT: { id: Ability; name: string; levels: Record<Grant, string> }[] = [
  {
    id: 'web',
    name: 'Look things up on the web',
    levels: {
      off: 'Claude works with what is here. It doesn’t search for charts either.',
      ask: 'You see each search and each address first, and say yes or no.',
      on: 'Claude searches and reads pages when an answer needs it.',
    },
  },
  {
    id: 'flight',
    name: 'Read the files of the flight',
    levels: {
      off: 'Claude sees the pictures of the footage only.',
      ask: 'You see the name of each file first, and say yes or no.',
      on: 'Claude reads any file of the flight you talk about, and of no other.',
    },
  },
  {
    id: 'install',
    name: 'Install what the app is missing',
    levels: {
      off: 'Claude only says what is missing.',
      ask: 'Claude’s answer comes with a key to install it.',
      on: 'It is installed as soon as you ask Claude for it.',
    },
  },
];
const LEVEL: [Grant, string][] = [
  ['off', 'Off'],
  ['ask', 'Ask me'],
  ['on', 'On'],
];

/** What Claude may do in a conversation, each thing on its own. */
export function Abilities({ s, put }: PartProps) {
  return (
    <Panel icon="check" title="What Claude may do in a conversation" id="may">
      <p className="quiet">
        Claude always knows the moments and the cut, and sees pictures of the footage. It never runs
        a command here, and your film changes only when you accept what it proposes.
      </p>
      <div className="folds">
        {WHAT.map(({ id, name, levels }) => (
          <Fold
            key={id}
            title={name}
            says={LEVEL.find(([level]) => level === s.may[id])?.[1] ?? ''}
          >
            <Choice
              className="one"
              legend={<span className="only-spoken">{name}</span>}
              name={`may-${id}`}
              options={LEVEL.map(([level, word]) => ({
                id: level,
                name: word,
                text: levels[level],
              }))}
              value={s.may[id]}
              choose={(v) => {
                put('may', { ...s.may, [id]: v });
              }}
            />
          </Fold>
        ))}
      </div>
      {s.may.web === 'on' && s.may.flight === 'on' && (
        <p className="quiet">
          With both the web and the files on, a misleading page could make Claude put something
          about your flight in an address. Ask me shows you each address first.
        </p>
      )}
    </Panel>
  );
}
