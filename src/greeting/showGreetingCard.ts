import type { Greeting } from './encodeGreeting';

/** The card over the scene: festive title + message. Text only via textContent (links are user input). */
export interface GreetingCard {
  update(greeting: Greeting): void;
}

/**
 * Snow settled on the top of each letter: the glyphs minus a copy shifted down leaves their
 * upward-facing edges; dilate, roughen with turbulence, sharpen, paint white, lay over the text.
 */
const SNOW_CAP_FILTER = `
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <filter id="snow-cap" x="-5%" y="-30%" width="110%" height="160%" color-interpolation-filters="sRGB">
    <feOffset in="SourceAlpha" dy="4" result="down"/>
    <feComposite in="SourceAlpha" in2="down" operator="out" result="rim"/>
    <feMorphology in="rim" operator="dilate" radius="0.9" result="thick"/>
    <feTurbulence type="fractalNoise" baseFrequency="0.11" numOctaves="2" seed="7" result="noise"/>
    <feDisplacementMap in="thick" in2="noise" scale="3.5" xChannelSelector="R" yChannelSelector="G" result="lumpy"/>
    <feGaussianBlur in="lumpy" stdDeviation="0.6" result="soft"/>
    <feOffset in="soft" dy="-1.2" result="raised"/>
    <feComponentTransfer in="raised" result="cap"><feFuncA type="linear" slope="3" intercept="-0.7"/></feComponentTransfer>
    <feFlood flood-color="#fbfdff"/>
    <feComposite in2="cap" operator="in" result="snow"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="snow"/></feMerge>
  </filter>
</svg>`;

function addSnowCapFilterOnce(): void {
  if (document.getElementById('snow-cap')) return;
  document.body.insertAdjacentHTML('beforeend', SNOW_CAP_FILTER);
}

export function showGreetingCard(initial: Greeting): GreetingCard {
  addSnowCapFilterOnce();
  const card = document.createElement('section');
  card.className = 'greeting-card';
  const title = document.createElement('h1');
  title.className = 'greeting-title';
  const message = document.createElement('p');
  message.className = 'greeting-message';
  card.append(title, message);
  document.body.appendChild(card);

  const update = (greeting: Greeting): void => {
    title.textContent = greeting.title;
    message.textContent = greeting.message;
    card.hidden = !greeting.title.trim() && !greeting.message.trim();
  };
  update(initial);
  // Fade in once the scene is up.
  requestAnimationFrame(() => card.classList.add('visible'));
  return { update };
}
