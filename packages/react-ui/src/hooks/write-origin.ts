/** The control that started a row's latest write, so dismissing the write's message puts focus back on it. */
export class WriteOrigin {
  #control: HTMLElement | undefined;

  /** Remembers the focused control as the one starting a write now. */
  readonly capture = (): void => {
    const active = document.activeElement;
    this.#control = active instanceof HTMLElement && active !== document.body ? active : undefined;
  };

  /** Focuses the remembered control; returns false when it has left the page. */
  readonly restore = (): boolean => {
    const control = this.#control;
    if (control === undefined || !control.isConnected) {
      return false;
    }

    control.focus();
    return true;
  };
}
