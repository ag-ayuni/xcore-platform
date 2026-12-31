/* The chosen theme before the first drawing: no white flash on the way into a dark application. See ThemeContext.tsx. */
(function () {
  var theme = '';
  try {
    theme = localStorage.getItem('xcore.theme') || '';
  } catch (e) {
    /* storage may be blocked */
  }
  if (!/^(classic|desert|azure|dark)$/.test(theme))
    theme = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'classic';
  document.documentElement.dataset.theme = theme;
})();
