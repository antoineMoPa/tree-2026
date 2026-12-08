import type { Greeting } from './encodeGreeting';
import { paintMaterialText, type TextMaterial } from './paintMaterialText';
import { SCENE_LIGHTING_EVENT } from './sceneLightingForText';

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

/** Wait for the bundled fonts, so the canvas paints in Mountains of Christmas and Lora, not a fallback. */
async function loadGreetingFonts(): Promise<void> {
  await Promise.all([
    document.fonts.load('700 64px "Mountains of Christmas"'),
    document.fonts.load('700 20px "Lora"'),
  ]).catch(() => undefined);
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

  let current = initial;
  let fontsReady = false;
  const paintBlock = (element: HTMLElement, text: string, material: TextMaterial): void => {
    // Screen-reader text, kept in the DOM; the canvas shows it.
    let label = element.querySelector<HTMLSpanElement>('span.material-text-label');
    if (!label) {
      label = document.createElement('span');
      label.className = 'material-text-label';
      element.prepend(label);
    }
    label.textContent = text;
    if (fontsReady) element.classList.toggle('material-painted', paintMaterialText(element, text, material));
  };
  const paint = (): void => {
    // Twice: the second pass only re-runs the shader (fields are cached), with each block's final
    // position once both have their height, so reflections line up with the scene behind them.
    for (let pass = 0; pass < 2; pass++) {
      paintBlock(title, current.title, 'gold');
      paintBlock(message, current.message, 'wood');
    }
  };
  const update = (greeting: Greeting): void => {
    current = greeting;
    card.hidden = !greeting.title.trim() && !greeting.message.trim();
    paint();
  };
  update(initial);
  void loadGreetingFonts().then(() => {
    fontsReady = true;
    paint();
    // Fade in once the scene is up and the letters are shaded.
    card.classList.add('visible');
  });
  // Re-light when the scene snapshot changes (first frame, camera settled).
  window.addEventListener(SCENE_LIGHTING_EVENT, () => {
    if (fontsReady) paint();
  });
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(paint, 150);
  });
  return { update };
}
