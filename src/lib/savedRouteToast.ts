/** Decide whether the yellow saved-route toast should be visible. */

export function shouldShowSavedRouteToast(opts: {
  online: boolean;
  fetchFailed: boolean;
  arrived: boolean;
  usingSavedRoute: boolean;
}): boolean {
  if (opts.arrived) return false;
  if (!opts.usingSavedRoute) return false;
  if (!opts.online) return true;
  return opts.fetchFailed;
}
