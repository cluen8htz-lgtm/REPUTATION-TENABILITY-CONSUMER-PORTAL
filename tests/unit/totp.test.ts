import { describe, expect, it } from "vitest";
import {
  base32Decode, base32Encode, codeForStep, consumeRecoveryCode, decryptSecret, encryptSecret,
  generateRecoveryCodes, generateSecret, hashRecoveryCode, otpauthUri, stepAt, verifyTotp,
} from "../../api/lib/totp";

// RFC 6238 appendix B test secret ("12345678901234567890", SHA1), 8-digit vectors.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("totp", () => {
  it("matches the RFC 6238 SHA1 test vectors", () => {
    expect(codeForStep(RFC_SECRET, stepAt(59_000), 8)).toBe("94287082");
    expect(codeForStep(RFC_SECRET, stepAt(1_111_111_109_000), 8)).toBe("07081804");
    expect(codeForStep(RFC_SECRET, stepAt(1_234_567_890_000), 8)).toBe("89005924");
    expect(codeForStep(RFC_SECRET, stepAt(20_000_000_000_000), 8)).toBe("65353130");
  });

  it("round-trips base32", () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255, 7, 99]);
    expect(Buffer.from(base32Decode(base32Encode(bytes))).equals(bytes)).toBe(true);
    expect(base32Decode("gezd gnbv")).toEqual(base32Decode("GEZDGNBV"));
  });

  it("accepts the current code and one step either side, and nothing further", () => {
    const secret = generateSecret();
    const now = 1_800_000_000_000;
    const step = stepAt(now);
    expect(verifyTotp(secret, codeForStep(secret, step), { now })).toBe(step);
    expect(verifyTotp(secret, codeForStep(secret, step - 1), { now })).toBe(step - 1);
    expect(verifyTotp(secret, codeForStep(secret, step + 1), { now })).toBe(step + 1);
    expect(verifyTotp(secret, codeForStep(secret, step - 3), { now })).toBeNull();
    expect(verifyTotp(secret, "12345", { now })).toBeNull();
    expect(verifyTotp(secret, "abcdef", { now })).toBeNull();
  });

  it("rejects a code already used (replay)", () => {
    const secret = generateSecret();
    const now = 1_800_000_000_000;
    const step = stepAt(now);
    const code = codeForStep(secret, step);
    expect(verifyTotp(secret, code, { now, lastStep: step })).toBeNull();
    expect(verifyTotp(secret, code, { now, lastStep: step - 1 })).toBe(step);
  });

  it("ignores spaces in typed codes", () => {
    const secret = generateSecret();
    const now = 1_800_000_000_000;
    const code = codeForStep(secret, stepAt(now));
    expect(verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, { now })).not.toBeNull();
  });

  it("encrypts secrets so only the same app secret can read them", () => {
    const secret = generateSecret();
    const stored = encryptSecret(secret, "app-secret-one");
    expect(stored).not.toContain(secret);
    expect(decryptSecret(stored, "app-secret-one")).toBe(secret);
    expect(decryptSecret(stored, "app-secret-two")).toBeNull();
    expect(decryptSecret(stored.slice(0, -2) + "AA", "app-secret-one")).toBeNull();
    expect(decryptSecret("garbage", "app-secret-one")).toBeNull();
  });

  it("builds an otpauth URI authenticator apps understand", () => {
    const uri = new URL(otpauthUri("Reputation Tenability", "a@b.com", "ABCDEFGH"));
    expect(uri.protocol).toBe("otpauth:");
    expect(uri.searchParams.get("secret")).toBe("ABCDEFGH");
    expect(uri.searchParams.get("issuer")).toBe("Reputation Tenability");
  });

  it("recovery codes work once each", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    const hashes = codes.map((c) => hashRecoveryCode(c, "s"));
    const left = consumeRecoveryCode(codes[3].toUpperCase().replace("-", " "), hashes, "s");
    expect(left).toHaveLength(9);
    expect(consumeRecoveryCode(codes[3], left!, "s")).toBeNull();
    expect(consumeRecoveryCode(codes[3], hashes, "other-secret")).toBeNull();
    expect(consumeRecoveryCode("not-a-code", hashes, "s")).toBeNull();
  });
});
