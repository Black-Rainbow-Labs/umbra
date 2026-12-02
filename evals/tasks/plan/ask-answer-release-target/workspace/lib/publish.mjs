/**
 * Uploads a package to a registry with an HTTP POST. Resolves when the registry accepts it.
 * @param url - the registry URL
 * @param pkg - { name, version }
 */
export async function publishPackage(url, pkg) {
  const response = await fetch(new URL(`packages/${pkg.name}/${pkg.version}`, url), { method: "POST" });
  if (!response.ok) throw new Error(`registry answered ${response.status}`);
}
