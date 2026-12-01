// Применяем тему и сохранённый акцент до первой отрисовки,
// чтобы не было вспышки светлой темы/лоадера у тёмной темы.
(function () {
  try {
    var theme = localStorage.getItem('plTheme');
    if (theme !== 'dark') theme = 'light';

    var root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-color-scheme', theme);
    if (theme === 'dark') root.classList.add('theme-dark');
    else root.classList.remove('theme-dark');

    var saved = localStorage.getItem('plAccentColor');
    var hex =
      saved && /^#?[0-9a-f]{6}$/i.test(saved)
        ? saved.charAt(0) === '#' ? saved : '#' + saved
        : theme === 'dark' ? '#58a366' : '#21808d';

    hex = hex.toLowerCase();
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255;
    var g = (n >> 8) & 255;
    var b = n & 255;

    root.style.setProperty('--color-primary', hex);
    root.style.setProperty('--color-primary-rgb', r + ', ' + g + ', ' + b);
    root.style.setProperty(
      '--color-primary-light',
      'rgba(' + r + ', ' + g + ', ' + b + ', 0.12)'
    );
  } catch (e) {
    // localStorage может быть недоступен — остаёмся на светлой теме.
  }
})();
