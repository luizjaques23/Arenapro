class SoundEngine {
  setMuted(_muted: boolean): void {
    // Som desativado permanentemente
  }

  playPoint(): void {}

  playGoal(): void {}

  playWhistle(): void {}

  playVictory(): void {}
}

export const soundEngine = new SoundEngine();
