# 0029: One file for each video to post, shared with the other apps

Flight-Studio, Sim-Pilot and Shorts-Studio each make videos to post, and each kept what belongs to them in its own way. The kit
was Markdown that Claude wrote and the app read back with rules for every way of writing a heading. What the user chose was in
`studio/kit.json`, where nothing else could find it.

- **`publish/<id>.json` is the truth about one video**: its file, pictures, titles, description, tags, settings, and where its
  licences let it be posted. The format is `publish/1`, and the studio skill owns it. The app has the same rules in
  `core/publish.ts`, and both are tested with the skill's own examples, copied to `tests/fakes/skills/studio/references`.
- **The Markdown beside it is made from it**, by the skill's `publish.mjs`. The app has the skill make it again when the file
  changes, and never replaces a text that somebody wrote by hand.
- **The title and the thumbnail the user chooses go into that file**, and so do the pictures they made. This replaces what 0026
  and 0027 say of the kit's texts staying as they were made. Claude's titles stay in `titles`, the best first. Claude's pick of
  the pictures is remembered in `studio/kit.json`, with what the file has no place for: a title of the user's own that isn't
  chosen now or is too long, and what they filled in for a placeholder.
- **A change made there by another app or by hand counts.** The page reads the choice from the file.
- **When Claude makes the kit again, the user's choices go back in** after it, as far as they are still there.
- **`publish/posted.json` has what is posted** (`posted/1`), by the name of the video and by site. It replaces
  `studio/posted.json` of 0028. A mark also says which video of the flight it was and which highlight, as the texts can outlive
  both. Marks of other apps stay as they are. Older marks are read from where they were, and go along with the next change.
- **Older kits keep working.** Without a `.json` the Markdown is read as before, and the choices stay beside the kit. They are not
  converted: their texts may be posted already. A `.json` with a mistake is named on the page, and the text is shown instead.
- **A new kit needs skills that know the format.** The app says so before it asks Claude, so nothing is paid for.

The app still never posts anything.
