/* 在页面画出来之前先套用上次的配色，避免打开新标签页时闪一下默认颜色 */
try {
  const b = JSON.parse(localStorage.getItem('boot') || 'null');
  if (b) {
    const r = document.documentElement;
    if (b.style) r.setAttribute('style', b.style);
    if (b.mode) r.dataset.mode = b.mode;
    (b.cls || []).forEach(c => r.classList.add(c));
    if (b.bg) r.style.setProperty('--boot-bg', b.bg);
  }
} catch (e) {}
