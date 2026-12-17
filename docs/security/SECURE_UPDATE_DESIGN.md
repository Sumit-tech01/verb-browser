# Secure Update Verification Foundation

**Version:** 0.6  
**Date:** 2026-12-17  
**Implementation:** `packages/security/src/manifest.ts` (`canonicalReleaseManifestPayload`, `verifySignedReleaseManifest`), `apps/desktop/src/main/index.ts` (`verb:guard:manifest-verify`)

---

## 1. Release Manifest Verification Design

Without publishing installers or embedding private signing keys in the repository, Phase 6 establishes the offline cryptographic verification core (`SignedReleaseManifest` / `verifySignedReleaseManifest`):

1. **Ed25519 Signature Verification:** Uses Node's built-in `crypto.verify(null, canonicalPayload, publicKeyPem, sig)` against canonical release metadata (`version`, `versionCode`, `platform`, `publishedAt`, `minAllowedVersionCode`, `artifactName`, `artifactSha256`, `artifactSizeBytes`, `releaseUrl`, `notes`).
2. **Version Rollback Protection:** Rejects any manifest where `versionCode < currentVersionCode` or `versionCode < minAllowedVersionCode` (`isDowngrade: true`).
3. **Platform & HTTPS Verification:** Enforces exact match against `expectedPlatform` (`darwin-x64` / `darwin-arm64` / `win32-x64` / `linux-x64`) and requires `https:` download URLs.
4. **Artifact Integrity Binding:** Validates 64-hex SHA-256 checksum format and rejects mismatched `actualArtifactSha256` digests.
5. **Key Hygiene:** Private Ed25519 signing keys stay offline/CI-secret-only; zero private keys exist in `verb-browser`.

---

## 2. Honest Distinction from OS Code Signing

- A signed Ed25519 release manifest **authenticates Verb metadata and blocks tampered/downgraded update payloads** at ₹0 cost.
- It does **not** eliminate macOS Gatekeeper or Windows SmartScreen warnings, which separately require Apple Developer ID notarization (\$99/yr) and Windows Authenticode publisher certificates during Phase 12 distribution.
