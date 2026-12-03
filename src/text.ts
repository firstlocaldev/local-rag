/** Shows control characters (terminal escape codes, CR, NUL...) as \u{..} so text from files or a model cannot drive the terminal. */
export function escapeControl(s: string, keepLineBreaks = false): string {
  const pattern = keepLineBreaks ? /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g : /[\u0000-\u001f\u007f-\u009f]/g;
  return s.replace(pattern, (c) => `\\u{${c.charCodeAt(0).toString(16)}}`);
}
