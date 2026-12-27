import type { CopyPiece } from '@flight-studio/core';
import { media, saved } from '../shared/api';
import { Icon } from '../shared/Icon';

/** Every picture of a piece and its texts, as files to take to another device. The film has its key in the list to post. */
export const Files = ({ id, piece }: { id: string; piece: CopyPiece }) => (
  <details>
    <summary>Download the pictures and texts</summary>
    <ul className="files" aria-label="Files to download">
      {[...piece.pictures, piece.file].map((f) => {
        const name = f.split('/').at(-1) ?? f;
        return (
          <li key={f}>
            {f !== piece.file && <img src={media(id, `publish/${f}`)} alt="" loading="lazy" />}
            <span className="grow wrap">
              {f === piece.file ? 'The texts as Claude wrote them' : name}
            </span>
            <a
              className="key"
              href={saved(id, `publish/${f}`)}
              download
              aria-label={`Download ${name}`}
            >
              <Icon name="download" />
              Download
            </a>
          </li>
        );
      })}
    </ul>
  </details>
);
