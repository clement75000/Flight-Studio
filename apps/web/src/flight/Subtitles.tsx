import { FileKey } from './PostList';

/** Beside the film, for the site it is posted on. */
export const Subtitles = ({ id, file, at }: { id: string; file: string; at: number }) => (
  <div className="row subtitles">
    <span className="grow">Subtitles for what is spoken, to add where you post it.</span>
    <div className="row">
      <FileKey id={id} path={file} at={at} name="the subtitles" />
    </div>
  </div>
);
