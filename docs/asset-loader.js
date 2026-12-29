// Transport only: reassemble the unmodified, embedded-texture GLB before parsing.
export async function loadExhibitionGLB(loader, manifestPath) {
  const manifestURL = new URL(manifestPath, document.baseURI);
  const response = await fetch(manifestURL);
  if (!response.ok) throw new Error(`Model manifest HTTP ${response.status}`);
  const manifest = await response.json();
  const parts = await Promise.all(manifest.parts.map(async path => {
    const result = await fetch(new URL(path, manifestURL));
    if (!result.ok) throw new Error(`Model part HTTP ${result.status}`);
    return new Uint8Array(await result.arrayBuffer());
  }));
  const actualLength = parts.reduce((sum, part) => sum + part.byteLength, 0);
  if (actualLength !== manifest.byteLength) throw new Error('Incomplete model download');
  const model = new Uint8Array(actualLength);
  let offset = 0;
  for (const part of parts) { model.set(part, offset); offset += part.byteLength; }
  if (globalThis.crypto?.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', model));
    const actualHash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (actualHash !== manifest.sha256) throw new Error('Model integrity check failed');
  }
  return loader.parseAsync(model.buffer, new URL('.', manifestURL).href);
}
