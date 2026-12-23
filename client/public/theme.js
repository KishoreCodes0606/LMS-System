/* Runs before the first paint, so a dark page never flashes white. Kept as a file so a strict content policy allows it. */
(function () {
  try {
    var choice = localStorage.getItem('smartlearn.theme') || 'light';
    var dark = choice === 'dark' || (choice === 'device' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch (e) {
    document.documentElement.dataset.theme = 'light';
  }
})();
