import { playCardTap } from './sound'

/** A selectable card was clicked: play the card tap and replay its short `card-select-pop` bounce. */
export function tapCard(card: HTMLElement) {
  playCardTap()
  card.classList.remove('card-pop')
  // Reading offsetWidth forces a reflow, so removing and re-adding the class restarts the animation.
  void card.offsetWidth
  card.classList.add('card-pop')
}
