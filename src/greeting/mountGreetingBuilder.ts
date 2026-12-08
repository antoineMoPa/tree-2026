import { buildShareLinkForGreeting, readGreetingFromUrl, type Greeting } from './encodeGreeting';
import { showGreetingCard } from './showGreetingCard';

/**
 * `?builder`: write a title and message, see them live on the scene, copy a personal link.
 * Nothing on the normal page links here.
 */
export function mountGreetingBuilder(): void {
  const greeting: Greeting = readGreetingFromUrl() ?? { title: 'Joyeux Noël!', message: 'Write something warm for your friends here.' };
  const card = showGreetingCard(greeting);

  const panel = document.createElement('form');
  panel.className = 'greeting-builder';
  panel.innerHTML = `
    <label>Title<input name="title" maxlength="80" autocomplete="off"></label>
    <label>Message<textarea name="message" rows="6" maxlength="1200"></textarea></label>
    <button type="submit">Copy link</button>
    <output name="status" aria-live="polite"></output>
  `;
  document.body.appendChild(panel);

  const titleInput = panel.elements.namedItem('title') as HTMLInputElement;
  const messageInput = panel.elements.namedItem('message') as HTMLTextAreaElement;
  const status = panel.elements.namedItem('status') as HTMLOutputElement;
  titleInput.value = greeting.title;
  messageInput.value = greeting.message;

  const readForm = (): Greeting => ({ title: titleInput.value, message: messageInput.value });
  // Re-shading runs a distance transform: wait for a pause in typing.
  let typingTimer = 0;
  panel.addEventListener('input', () => {
    clearTimeout(typingTimer);
    typingTimer = window.setTimeout(() => card.update(readForm()), 120);
    status.textContent = '';
  });
  panel.addEventListener('submit', async (event) => {
    event.preventDefault();
    const link = buildShareLinkForGreeting(readForm());
    try {
      await navigator.clipboard.writeText(link);
      status.textContent = 'Link copied.';
    } catch {
      // Clipboard blocked (e.g. file://): show the link so it can be copied by hand.
      status.textContent = link;
    }
  });
}
