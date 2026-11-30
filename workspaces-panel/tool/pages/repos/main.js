// main.js — start the page once every script above is loaded.

const icons = makeIcons(DATA.repos, DATA.ownerIcons, DATA.projectIcons);
let repos = null;

// The author's commits per day, summed over the repos the filters show.
function commitDays() {
  const days = new Map();
  for (const repo of DATA.repos) {
    if (!filter.matches(rowIdentity(repo))) continue;
    for (const [date, count] of Object.entries(repo.days || {})) days.set(date, (days.get(date) || 0) + count);
  }
  return days;
}
const filter = createFilter({
  root: $('filters'),
  catalog: CATALOG,
  onChange: () => { calendar.setDays(commitDays()); repos.render(); },
});
const calendar = createCalendar({
  root: $('calendar'),
  days: commitDays(),
  countText: (n) => plural(n, 'commitOne', 'commitMany'),
  titleText: () => t('activity'),
  yearText: (total, year, { system }) => system === 'gregory' && !filter.active()
    ? formatYearActivity(DATA.activity, year, { total, author: DATA.author })
    : `<b>${plural(total, 'commitOne', 'commitMany')}</b> · ${year}`,
  hintText: () => t('selectionHint'),
  onSelect: () => repos && repos.render(),
  storageKey: 'calendar',
});
repos = initRepos(icons, calendar.range, filter);
startApp([{ render: filter.paint }, calendar, repos]);
