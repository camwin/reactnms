function norm(value) {
  return String(value || '').trim().toLowerCase();
}

export function intentDiffs(intent, reality) {
  const diffs = [];
  if (norm(intent?.name) && norm(reality?.name) && norm(intent.name) !== norm(reality.name)) diffs.push('name');
  const site = norm(intent?.site);
  const location = norm(reality?.location);
  if (site && location && !location.includes(site) && !site.includes(location)) diffs.push('location');
  if (norm(intent?.serial) && norm(reality?.serial) && norm(intent.serial) !== norm(reality.serial)) diffs.push('serial');
  return diffs;
}
