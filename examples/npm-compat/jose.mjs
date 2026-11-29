import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";

const es256Audience = "spacepress-npm-compat";
const es256AudienceClaim = ["fixture-service", es256Audience];
const es256AudienceOptions = ["unmatched-fixture", es256Audience];
const jwk = "{ kty: string; crv: string; x: string; y: string }";
const inputType = `{
  privateJwk: ${jwk} & { d: string };
  publicJwk: ${jwk};
  nodeToken: string;
}`;

export const jose = {
  name: "jose",
  version: "6.1.0",
  entry: "dist/webapi/index.js",
  binding: "SignJWT, jwtVerify, importJWK",
  format: "esm",
  named: true,
  bareOnly: true,
  javascript: true,
  action: "mutation",
  inputType,
  body: `
    const secret = new TextEncoder().encode("spacepress npm compatibility fixture only");
    const hs256Token = await new SignJWT({ sub: "hs256-fixture", title: "Café" })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .sign(secret);
    const hs256Options = { algorithms: ["HS256"] };
    const hs256 = await jwtVerify(hs256Token, secret, hs256Options);
    const signatureStart = hs256Token.lastIndexOf(".") + 1;
    const replacement = hs256Token[signatureStart] === "A" ? "B" : "A";
    const tamperedToken = hs256Token.slice(0, signatureStart) + replacement + hs256Token.slice(signatureStart + 1);
    let badSignatureCode = "";
    try {
      await jwtVerify(tamperedToken, secret, hs256Options);
    } catch (error) {
      badSignatureCode = error.code;
    }

    const es256PrivateKey = await importJWK(input.privateJwk, "ES256");
    const es256PublicKey = await importJWK(input.publicJwk, "ES256");
    const es256Options = { algorithms: ["ES256"], audience: ${JSON.stringify(es256AudienceOptions)} };
    const nodeJwt = await jwtVerify(input.nodeToken, es256PublicKey, es256Options);
    let badAudienceCode = "";
    try {
      await jwtVerify(input.nodeToken, es256PublicKey, { algorithms: ["ES256"], audience: "unmatched-fixture" });
    } catch (error) {
      badAudienceCode = error.code;
    }
    const rawJwkFirst = await jwtVerify(input.nodeToken, input.publicJwk, es256Options);
    const rawJwkAgain = await jwtVerify(input.nodeToken, input.publicJwk, es256Options);
    let frozenJwkError = "";
    try {
      input.publicJwk.crv = "P-384";
    } catch (error) {
      frozenJwkError = error.name;
    }
    const es256Token = await new SignJWT({ sub: "compiled-es256-fixture", aud: ${JSON.stringify(es256AudienceClaim)} })
      .setProtectedHeader({ alg: "ES256", typ: "JWT" })
      .sign(es256PrivateKey);

    return {
      hs256Token,
      hs256Claims: hs256.payload,
      hs256Header: hs256.protectedHeader,
      badSignatureCode,
      nodeClaims: nodeJwt.payload,
      nodeHeader: nodeJwt.protectedHeader,
      badAudienceCode,
      rawJwkClaims: [rawJwkFirst.payload, rawJwkAgain.payload],
      rawJwkFrozen: frozenJwkError === "TypeError" && input.publicJwk.crv === "P-256",
      es256Token,
    };
  `,
  async prepare({ SignJWT, jwtVerify, importJWK }) {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const privateJwk = privateKey.export({ format: "jwk" });
    const publicJwk = publicKey.export({ format: "jwk" });
    const publicCryptoKey = await importJWK(publicJwk, "ES256");
    const nodeToken = await new SignJWT({ sub: "node-es256-fixture", aud: es256AudienceClaim })
      .setProtectedHeader({ alg: "ES256", typ: "JWT" })
      .sign(await importJWK(privateJwk, "ES256"));

    return {
      input: { privateJwk, publicJwk, nodeToken },
      async compare(actual, expected) {
        const { es256Token, ...actualStable } = actual;
        const { es256Token: nodeEs256Token, ...expectedStable } = expected;
        assert.deepEqual(actualStable, expectedStable);
        assert.equal(actual.badSignatureCode, "ERR_JWS_SIGNATURE_VERIFICATION_FAILED");
        assert.deepEqual(actual.nodeClaims, { sub: "node-es256-fixture", aud: es256AudienceClaim });
        assert.deepEqual(actual.nodeHeader, { alg: "ES256", typ: "JWT" });
        assert.equal(actual.badAudienceCode, "ERR_JWT_CLAIM_VALIDATION_FAILED");
        assert.deepEqual(actual.rawJwkClaims, [actual.nodeClaims, actual.nodeClaims]);
        assert.equal(actual.rawJwkFrozen, true);

        const verifyOptions = { algorithms: ["ES256"], audience: es256AudienceOptions };
        const nodeSigned = await jwtVerify(nodeEs256Token, publicCryptoKey, verifyOptions);
        const phpSigned = await jwtVerify(es256Token, publicCryptoKey, verifyOptions);
        assert.deepEqual(phpSigned, nodeSigned);
        assert.deepEqual(phpSigned.payload, { sub: "compiled-es256-fixture", aud: es256AudienceClaim });
      },
    };
  },
};
