export function prune(photos) {
  const kept = photos.filter((p) => !p.blurry);
  return kept;
}
