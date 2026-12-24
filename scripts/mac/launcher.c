// Opens Terminal and starts the game in it. Terminal opens files that end in
// .command, so this writes one that runs the game and points Terminal at it.
#include <limits.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

// Inside single quotes in a shell script, only the single quote is special.
static void quoted(FILE *out, const char *text) {
  fputc('\'', out);
  for (; *text; text++) {
    if (*text == '\'') fputs("'\\''", out);
    else fputc(*text, out);
  }
  fputc('\'', out);
}

int main(void) {
  char raw[PATH_MAX], here[PATH_MAX], folder[PATH_MAX], script[PATH_MAX];
  uint32_t size = sizeof raw;
  if (_NSGetExecutablePath(raw, &size) || !realpath(raw, here)) return 1;
  for (int up = 0; up < 2; up++) *strrchr(here, '/') = 0; // .../Junk Monster.app/Contents

  const char *temporary = getenv("TMPDIR");
  snprintf(folder, sizeof folder, "%s/junkmonster.XXXXXX", temporary ? temporary : "/tmp");
  if (!mkdtemp(folder)) return 1;
  snprintf(script, sizeof script, "%s/Junk Monster.command", folder);
  FILE *out = fopen(script, "w");
  if (!out) return 1;
  fputs("#!/bin/sh\nclear\ncase \"$(uname -m)\" in arm64) node=node-arm64 ;; *) node=node-x64 ;; esac\napp=", out);
  quoted(out, here);
  fputs("/Resources\nexec \"$app/$node\" \"$app/junkmonster.cjs\"\n", out);
  if (fclose(out) || chmod(script, 0700)) return 1;

  execl("/usr/bin/open", "open", "-a", "Terminal", script, (char *)NULL);
  return 1;
}
