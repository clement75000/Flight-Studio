// The text to read and paste, made from a video's <id>.json. The real one checks the file as well.
export const madeFrom = (id) =>
  `Made from \`${id}.json\`: change that file, then run publish.mjs --write.`;

export const copyFile = (x) =>
  [
    `# ${{ video: 'YouTube', highlight: 'Highlight', short: 'Short' }[x.kind]}: ${x.youtube.title}`,
    madeFrom(x.id),
    `- Video: \`${x.video.file}\``,
    `- Thumbnail: \`${x.pictures.pick}\``,
    `- Other thumbnails: ${x.pictures.all.filter((f) => f !== x.pictures.pick).join(', ')}`,
    x.notes ?? '',
    `## Titles`,
    [...new Set([x.youtube.title, ...x.youtube.titles])].map((t, i) => `${i + 1}. ${t}`).join('\n'),
    `## Description`,
    `---\n${x.youtube.description}\n---`,
    `## Tags`,
    `\`\`\`text\n${x.youtube.tags.join(', ')}\n\`\`\`\n`,
  ].join('\n\n');
