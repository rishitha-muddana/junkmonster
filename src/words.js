// Sizes, ages and kinds of files, in plain words.
export function size(bytes) {
  if (!bytes) return '0 MB';
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let n = bytes, i = 0;
  while (n >= 999.5 && i < 4) (n /= 1000), i++;
  return `${i > 2 && n < 99.5 ? n.toFixed(1).replace(/\.0$/, '') : Math.round(n)} ${units[i]}`;
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function since(ms) {
  const minutes = ms / 60000, hours = minutes / 60, days = hours / 24;
  if (minutes < 1) return 'less than a minute';
  if (minutes < 60) return count(Math.floor(minutes), 'minute');
  if (hours < 24) return count(Math.floor(hours), 'hour');
  if (days < 60) return count(Math.floor(days), 'day');
  if (days < 730) return count(Math.floor(days / 30.4), 'month');
  return count(Math.floor(days / 365.25), 'year');
}

const KINDS = {
  Video: 'mp4 mov mkv avi webm m4v wmv',
  Music: 'mp3 wav m4a flac aac ogg',
  Picture: 'jpg jpeg png gif heic webp bmp tif tiff svg psd raw cr2 nef arw dng',
  PDF: 'pdf',
  Document: 'doc docx odt rtf pages txt md',
  Slides: 'ppt pptx odp key',
  Spreadsheet: 'xls xlsx ods numbers csv tsv',
  Archive: 'zip rar 7z tar gz tgz bz2 xz zst',
  'Disk image': 'iso dmg img vhd vhdx vmdk',
  Program: 'exe msi msix pkg deb rpm appimage apk jar',
};
const byEnding = new Map(Object.entries(KINDS).flatMap(([kind, list]) => list.split(' ').map((e) => [e, kind])));

export function kind(path) {
  const ending = path.match(/[^./\\]\.([^./\\]+)$/)?.[1].toLowerCase();
  return byEnding.get(ending) || (ending && ending.length < 8 ? `${ending.toUpperCase()} file` : 'File');
}
