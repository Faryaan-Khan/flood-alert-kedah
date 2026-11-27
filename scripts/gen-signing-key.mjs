// Generates the Ed25519 key pair that signs the public alert feeds.
//   node scripts/gen-signing-key.mjs
// Prints the PRIVATE key (store it as the secret CAP_SIGNING_KEY; never commit
// it) and the PUBLIC key (set as CAP_PUBLIC_KEY; it is served at
// /.well-known/feed-signing-key.json for consumers).
const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
const priv = await crypto.subtle.exportKey('jwk', privateKey);
const pub = await crypto.subtle.exportKey('jwk', publicKey);
const kid = `feed-${new Date().toISOString().slice(0, 10)}`;
console.log('CAP_SIGNING_KEY (secret):');
console.log(JSON.stringify({ ...priv, kid }));
console.log('\nCAP_PUBLIC_KEY (public):');
console.log(JSON.stringify({ ...pub, kid }));
