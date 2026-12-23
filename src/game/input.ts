import { packInput } from '../physics/vehicle';

export type Action = 'restart' | 'pause' | 'camera' | 'notes' | 'line' | 'skip' | 'mute';
const ACTIONS: Record<string, Action> = {
  KeyR: 'restart',
  Escape: 'pause',
  KeyP: 'pause',
  KeyV: 'camera',
  KeyC: 'notes',
  KeyL: 'line',
  Enter: 'skip',
  KeyM: 'mute',
};
const DRIVE = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
  'Space',
]);

export class Input {
  private keys = new Set<string>();
  touch = { active: false, steer: 0, brake: false, drift: false, boost: false };
  enabled = false;
  onAction: (a: Action) => void = () => {};
  constructor() {
    addEventListener('keydown', this.down);
    addEventListener('keyup', this.up);
    addEventListener('blur', this.clear);
  }
  private typing(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    return !!t?.closest?.('input,textarea,select,[contenteditable]');
  }
  private down = (e: KeyboardEvent) => {
    if (this.typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.enabled && DRIVE.has(e.code)) {
      this.keys.add(e.code);
      e.preventDefault();
    }
    if (!e.repeat && ACTIONS[e.code] && (this.enabled || e.code === 'KeyM')) {
      this.onAction(ACTIONS[e.code]);
    }
  };
  private up = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  clear = () => {
    this.keys.clear();
    Object.assign(this.touch, { steer: 0, brake: false, drift: false, boost: false });
  };
  read(): number {
    const k = (...c: string[]) => c.some((x) => this.keys.has(x)),
      t = this.touch;
    let steer = (k('KeyA', 'ArrowLeft') ? 1 : 0) - (k('KeyD', 'ArrowRight') ? 1 : 0);
    let gas = k('KeyW', 'ArrowUp'),
      brake = k('KeyS', 'ArrowDown'),
      drift = k('ShiftLeft', 'ShiftRight'),
      boost = k('Space');
    if (t.active) {
      if (!steer) steer = t.steer;
      brake ||= t.brake;
      drift ||= t.drift;
      boost ||= t.boost;
      gas ||= !brake;
    }
    const g = navigator.getGamepads?.()?.[0];
    if (g?.mapping === 'standard') {
      const x = g.axes[0];
      if (Math.abs(x) > 0.12) steer = -Math.sign(x) * ((Math.abs(x) - 0.12) / 0.88) ** 1.4;
      gas ||= g.buttons[7]?.value > 0.2;
      brake ||= g.buttons[6]?.value > 0.2;
      drift ||= g.buttons[0]?.pressed || g.buttons[5]?.pressed;
      boost ||= g.buttons[2]?.pressed || g.buttons[1]?.pressed;
    }
    return packInput(steer, gas, brake, drift, boost);
  }
  dispose() {
    removeEventListener('keydown', this.down);
    removeEventListener('keyup', this.up);
    removeEventListener('blur', this.clear);
  }
}
