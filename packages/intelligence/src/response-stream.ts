export interface ActiveStreamState {
  requestId: string;
  profileId: string;
  conversationId: string;
  messageId: string;
  cancelled: boolean;
  accumulated: string;
}

export class ResponseStreamCoordinator {
  private readonly activeStreams = new Map<string, ActiveStreamState>();

  register(state: ActiveStreamState): void {
    this.activeStreams.set(state.requestId, state);
  }

  get(requestId: string): ActiveStreamState | undefined {
    return this.activeStreams.get(requestId);
  }

  getActiveForProfile(profileId: string): ActiveStreamState | null {
    for (const s of this.activeStreams.values()) {
      if (s.profileId === profileId) return s;
    }
    return null;
  }

  appendDelta(requestId: string, delta: string): ActiveStreamState | null {
    const entry = this.activeStreams.get(requestId);
    if (!entry || entry.cancelled) return null;
    entry.accumulated += delta;
    return entry;
  }

  markCancelled(requestId: string): ActiveStreamState | null {
    const entry = this.activeStreams.get(requestId);
    if (!entry) return null;
    entry.cancelled = true;
    return entry;
  }

  cancelAllForProfile(profileId: string): string[] {
    const ids: string[] = [];
    for (const entry of this.activeStreams.values()) {
      if (entry.profileId === profileId) {
        entry.cancelled = true;
        ids.push(entry.requestId);
      }
    }
    return ids;
  }

  complete(requestId: string): ActiveStreamState | null {
    const entry = this.activeStreams.get(requestId) ?? null;
    this.activeStreams.delete(requestId);
    return entry;
  }
}
