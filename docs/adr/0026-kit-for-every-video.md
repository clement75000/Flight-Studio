# 0026: The publish kit is for every finished video

The kit was made for the long film only, from before there were Shorts and a highlight. The Shorts had their words on a page
of their own, the highlight had none, and the Publish page did not say so.

- **One button, every video that is up to date**: the film, the highlight, the Shorts. A video that is older than what is on its
  page is left out, and the page says so: its pictures and words would be for something that is about to be replaced.
- **What is missing can be added alone.** A Short made after the kit doesn't cost a whole new one, and the texts and pictures
  that are there, which may be posted already, stay as they are.
- **A Short keeps its words.** Its title, text and tags are what the user approved on the Shorts page, so Claude copies them.
  It adds to them for YouTube: a few sentences about the flight, a placeholder for the link to the full flight, the same as the
  highlight's, so it is filled in once, and 15 to 25 tags. It makes three covers, each on another moment, so that there is a
  choice (it was one at first). The highlight gets five titles and three thumbnails, fewer than the film, as each one costs.
- **How many thumbnails is the user's choice**, under Settings, for the film, the highlight and each Short: from one to eight.
  Five, three and three are only what it starts with.
- **The names of the files say which video they belong to**: `highlight-…`, `short-<number>-…`. Nothing else is kept, so a kit
  made with the skill in Claude Code reads the same. A video that is newer than its copy in `publish/videos` was made again.
- **A picture belongs to the post that names it**, or whose name it begins with. What is left belongs to the film.

The kit's texts are JSON files since [0029](0029-one-file-for-each-video.md).
