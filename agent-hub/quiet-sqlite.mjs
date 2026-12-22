// node:sqlite (the task queue, search, spend) announces that it is experimental
// on every command. That one line is noise here; every other warning still
// prints. Import this before anything that loads node:sqlite.
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
  if (/SQLite is an experimental feature/.test(String(warning?.message ?? warning))) return;
  emitWarning.call(process, warning, ...rest);
};
