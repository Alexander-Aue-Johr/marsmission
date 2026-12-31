import { MathUtils } from '../vendor/three.module.min.mjs';

const flightHeight = 2.4;
export const jumpHeight = 1.3;
const gravity = 12;

export function createPonyControls(actors) {
  const player = actors[0];
  const position = player.actor.position;
  const selector = document.getElementById('pony-picker');
  const buttons = [...selector.querySelectorAll('button')];
  const action = document.getElementById('pony-action');
  const label = action.querySelector('span');
  let flying = false;
  let velocity = 0;
  let landed = false;

  function showSelection() {
    for (const [index, button] of buttons.entries()) {
      button.setAttribute('aria-pressed', String(index === player.pony.index));
    }
    action.classList.toggle('landing', flying);
    if (player.pony.canFly) label.textContent = flying ? 'Landen' : 'Fliegen';
    else label.textContent = 'Springen';
  }

  // The scene follows the first actor's transform. Exchange only the rigs so
  // switching preserves the camera and the player's distance from the radio.
  function select(index) {
    const other = actors.find(actor => actor.pony.index === index);
    if (!other || other === player) return;
    const previous = player.pony;
    player.equip(other.pony);
    other.equip(previous);
    if (!player.pony.canFly) flying = false;
    showSelection();
  }

  function perform() {
    if (player.pony.canFly) {
      flying = !flying;
      showSelection();
    } else if (position.z === 0) {
      velocity = Math.sqrt(2 * gravity * jumpHeight);
    }
  }

  function key(event) {
    if (event.target.closest?.('button, input, select, textarea, [contenteditable]')) return false;
    if (event.code === 'Space') perform();
    else if (/^(Digit|Numpad)[1-3]$/.test(event.code)) select(Number(event.code.at(-1)) - 1);
    else return false;
    event.preventDefault();
    return true;
  }

  function update(delta, seconds) {
    const previous = position.z;
    if (player.pony.canFly) {
      // Critically damped motion keeps take-off and landing smooth even
      // when the player reverses direction halfway through a manoeuvre.
      const target = flying ? flightHeight + 0.075 * Math.sin(2.6 * seconds) : 0;
      const offset = previous - target;
      const rate = 7;
      const decay = Math.exp(-rate * delta);
      const change = (velocity + rate * offset) * delta;
      position.z = target + (offset + change) * decay;
      velocity = (velocity - rate * change) * decay;
    } else {
      position.z += velocity * delta - 0.5 * gravity * delta ** 2;
      velocity -= gravity * delta;
    }
    if (!flying && position.z < 0.018 && velocity <= 0) {
      position.z = 0;
      velocity = 0;
    }
    landed = previous > 0 && position.z === 0;
  }

  for (const [index, button] of buttons.entries()) {
    button.addEventListener('click', () => {
      button.blur();
      select(index);
    });
  }
  action.addEventListener('click', () => {
    action.blur();
    perform();
  });
  showSelection();

  // Follow most of the ascent, leaving the floor in view as a height reference.
  function followCamera(view, distance) {
    const zoom = MathUtils.smoothstep(distance, 2, 4.5) * (1 - MathUtils.smoothstep(distance, 8, 15));
    const offset = Math.min(0.76, position.z * 0.56) * zoom;
    view.position.z -= offset;
    view.target.z -= offset;
  }

  return {
    key, perform, update, followCamera,
    next: () => select((player.pony.index + 1) % actors.length),
    get flying() { return flying; },
    get landed() { return landed; },
    get speedFactor() { return 1 + 0.9 * MathUtils.smoothstep(position.z, jumpHeight, flightHeight); }
  };
}
