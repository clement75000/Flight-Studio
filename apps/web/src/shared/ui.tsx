import { useMutation } from '@tanstack/react-query';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import type { Check, Job } from '@flight-studio/core';
import { post } from './api';
import { Icon, type IconName } from './Icon';

type KeyProps = ComponentPropsWithRef<'button'> & {
  look?: 'main' | 'quiet' | 'pencil' | 'record';
  big?: boolean;
  /** Before its words. */
  icon?: IconName;
};
export const Key = ({ look, big, icon, className = '', children, ...p }: KeyProps) => (
  <button type="button" className={`key ${look ?? ''} ${big ? 'big' : ''} ${className}`} {...p}>
    {icon && <Icon name={icon} />}
    {children}
  </button>
);

export const Panel = ({
  title,
  id,
  aside,
  icon,
  children,
  className = '',
}: {
  title?: string;
  /** Before the title. */
  icon?: IconName;
  /** Where a link on or to this page leads. */
  id?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <section id={id} className={`panel ${className}`}>
    {title && (
      <header className="panel-head">
        <h2>
          {icon && <Icon name={icon} />}
          {title}
        </h2>
        {aside}
      </header>
    )}
    {children}
  </section>
);
/** Something went wrong: what, and what to do, never by colour alone. */
export const Trouble = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="trouble" role="alert">
    <span className="sign" aria-hidden="true">
      !
    </span>
    <div className="grow">{children}</div>
    {action}
  </div>
);
export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const Field = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) => (
  <label className="field">
    <span>{label}</span>
    {children}
    {hint && <small>{hint}</small>}
  </label>
);

const SIGN = { ok: '✓', warn: '–', bad: '!' } as const;
const WORD = { ok: 'Ready', warn: 'Optional', bad: 'Needed' } as const;
export const Checks = ({ list }: { list: readonly Check[] }) => (
  <ul className="checks">
    {list.map((c) => (
      <li key={c.id} className={c.state}>
        <span className="sign" role="img" aria-label={WORD[c.state]}>
          {SIGN[c.state]}
        </span>
        <div>
          <strong>{c.name}</strong> <span className="quiet wrap">{c.text}</span>
          {c.fix && <p className="fix">{c.fix}</p>}
        </div>
      </li>
    ))}
  </ul>
);

/** What needs no attention, one press away. */
export const Fine = ({ list }: { list: readonly Check[] }) =>
  list.length > 0 && (
    <details>
      <summary>{list.length === 1 ? '1 check is fine' : `${list.length} checks are fine`}</summary>
      <Checks list={list} />
    </details>
  );

/** A job at work, with its Stop key. */
export function Working({ job, children }: { job: Job; children?: ReactNode }) {
  const stop = useMutation({ mutationFn: () => post(`/api/jobs/${job.id}/stop`) });
  return (
    <div className="working" role="status">
      <div className="grow">
        <span>{job.state === 'waiting' ? job.text || 'Waiting for its turn' : job.text}</span>
        <progress
          aria-label={job.text || 'Working'}
          {...(job.progress === null ? {} : { value: job.progress })}
        />
      </div>
      {children}
      <Key
        icon="stop"
        disabled={stop.isPending || stop.isSuccess}
        onClick={() => {
          stop.mutate();
        }}
      >
        {stop.isSuccess ? 'Stopping' : 'Stop'}
      </Key>
      {stop.error && <Trouble>It was not stopped. {errorText(stop.error)}</Trouble>}
    </div>
  );
}
