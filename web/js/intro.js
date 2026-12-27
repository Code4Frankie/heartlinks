// Opening screen. Runs before the page is drawn, so nothing flashes first.
// It plays when someone arrives at the site or refreshes the home page, not between pages.
(() => {
  const SECONDS = 10;
  const root = document.documentElement;
  root.classList.add('js');
  let seen = location.pathname !== '/'; // the answer when storage is off
  try { seen = sessionStorage.getItem('hl-intro') === 'seen'; } catch { /* storage is off */ }
  const refreshedHome = location.pathname === '/' && performance.getEntriesByType('navigation')[0]?.type === 'reload';
  // A link that opens a new tab, such as Terms, comes from a page where it already played.
  if ((seen || document.referrer.startsWith(`${location.origin}/`)) && !refreshedHome) return;

  root.classList.add('intro');
  const finish = () => {
    try { sessionStorage.setItem('hl-intro', 'seen'); } catch { /* storage is off */ }
    root.classList.add('intro-out');
    setTimeout(() => root.classList.remove('intro', 'intro-spin', 'intro-out'), 600);
  };
  // The 10 seconds start once the logo can be seen.
  const logo = new Image();
  logo.onload = () => { root.classList.add('intro-spin'); setTimeout(finish, SECONDS * 1000); };
  logo.onerror = finish;
  logo.src = '/assets/logo.png';
})();
