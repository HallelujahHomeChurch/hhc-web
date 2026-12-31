// Only a verified public point may enter the public Docker build argument.
import {createPublicKey} from 'node:crypto';

const input = process.env.SECURE_TRANSFER_PUBLIC_JWK;
if (input) {
  try {
    const key = JSON.parse(input);
    if (Object.keys(key).sort().join(',') !== 'crv,kty,x,y' ||
        key.kty !== 'EC' || key.crv !== 'P-256') throw new Error();
    const point = createPublicKey({key, format: 'jwk'}).export({format: 'jwk'});
    if (point.x !== key.x || point.y !== key.y) throw new Error();
    process.stdout.write(JSON.stringify(point));
  } catch {
    console.error('Expected a public P-256 JWK with only kty, crv, x and y.');
    process.exitCode = 1;
  }
}
