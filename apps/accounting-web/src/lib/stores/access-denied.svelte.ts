export interface AccessDeniedDetail {
  message: string;
  routeKey: string;
  entityId: string | null;
  requestPath: string;
  method: string;
}

interface AccessDeniedState {
  detail: AccessDeniedDetail | null;
}

const state = $state<AccessDeniedState>({
  detail: null,
});

export const accessDenied = {
  get active() {
    return state.detail !== null;
  },
  get detail() {
    return state.detail;
  },

  show(detail: AccessDeniedDetail): void {
    state.detail = detail;
  },

  clear(): void {
    state.detail = null;
  },

  clearIfContextChanged(routeKey: string, entityId: string | null): void {
    // entityId is null until /me succeeds. Clearing then would remount the page,
    // which asks /me again: an endless loop while /me itself is refused.
    if (
      state.detail &&
      (state.detail.routeKey !== routeKey ||
        (entityId !== null && state.detail.entityId !== entityId))
    ) {
      state.detail = null;
    }
  },
};
