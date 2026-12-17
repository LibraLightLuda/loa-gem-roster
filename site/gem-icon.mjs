const iconType = { 광휘: 'radiant', 겁화: 'damage', 작열: 'cooldown', 멸화: 'legacy-damage', 홍염: 'legacy-cooldown' };

export function gemIcon(type, level) {
  const image = document.createElement(iconType[type] ? 'img' : 'i');
  image.className = 'gem-icon';
  image.setAttribute('aria-hidden', 'true');
  if (iconType[type]) {
    image.src = `./assets/loa/${iconType[type]}-${level}.png`;
    image.alt = '';
    image.decoding = 'async';
  } else {
    image.classList.add(type === '성휘' ? 'star-icon' : 'empty-icon');
    image.textContent = type === '성휘' ? '✦' : '◇';
  }
  return image;
}
