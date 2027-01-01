# 0027: Titles and pictures with your own words

The Publish page only let the user choose between what Claude had made. A Short had one title and one cover, so its tabs for
them were hidden, and there was no way to have other words.

- **Every post has a Title and a Thumbnail tab**, also when there is nothing to choose between yet.
- **The user's title stands beside Claude's**, one for each post. It is kept in `studio/kit.json` with the choices, so the kit's
  texts stay as they were made.
- **The app makes the pictures itself**, with the studio skill's `thumb.mjs`. Claude is not asked: the words are the user's, and
  the script does the layout. It costs nothing and takes seconds.
- **Each line has a field of its own**: two large ones and a small one, as the script draws them. The app split a title by
  itself at first, and broke it where no person would.
- **What the words go on is chosen, one picture for each.** First come pictures of the kit whose design Claude left in
  `package/`: they are made again with the same frame and layout. They are found by comparing the files, as the kit's copies
  have other names, and a design that names a file outside the flight is left out. Then come the shots of the video. A Short
  knows where the aircraft is in each, so it is whole; elsewhere the frame is shown as it was filmed.
- **Nothing is replaced.** They are new files, `<name of the post>-own-<number>`, and a new kit leaves them alone.
- **Any picture can be deleted**, the user's or Claude's, after a second press. Only what the kit shows can be named.
- **A flight without the app gets no logo and no name**, as in the rest of its kit.

Since [0029](0029-one-file-for-each-video.md) the chosen title and the new pictures also go into the video's own file.
