import { media } from '../shared/api';

/**
 * A picture of the kit that can be dragged onto another site, and from there is a file.
 *
 * The browser does it: when an `<img>` of our own is dragged, Chrome and Edge hand over the file it was loaded
 * from, under the last name in its address. So `src` is always the kit's own file, never a smaller copy, and
 * nothing may be changed in `dragstart`: a file added there by a script leaves the page as its name only
 * (Chromium's `DragAndDropJSFileObjects`, still off). Firefox hands over a link: `.drag-hint` is not shown there.
 */
export function DragPicture({
  id,
  file,
  alt,
  onTake,
}: {
  id: string;
  file: string;
  alt: string;
  /** Something took the picture where it was dropped. */
  onTake?: () => void;
}) {
  return (
    <img
      className="drag-picture"
      src={media(id, `publish/${file}`)}
      alt={alt}
      draggable
      loading="lazy"
      onDragEnd={(e) => {
        if (wasTaken(e.dataTransfer.dropEffect)) onTake?.();
      }}
    />
  );
}

/** A drag that was let go over nothing, or stopped with Escape, ends with "none". */
export const wasTaken = (effect: DataTransfer['dropEffect']): boolean => effect !== 'none';

/** Only a mouse can do it. The key beside the picture is there for everybody else. */
export const DragHint = ({ onto }: { onto: string }) => (
  <span className="quiet drag-hint">Drag it onto {onto}</span>
);
