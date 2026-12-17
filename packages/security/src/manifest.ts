import crypto from 'node:crypto';
import type { ManifestVerifyResult, SignedReleaseManifest } from '@verb/shared-types';

export function canonicalReleaseManifestPayload(
  manifest: Omit<SignedReleaseManifest, 'signatureBase64'>
): string {
  return JSON.stringify({
    version: manifest.version,
    versionCode: manifest.versionCode,
    platform: manifest.platform,
    publishedAt: manifest.publishedAt,
    minAllowedVersionCode: manifest.minAllowedVersionCode,
    artifactName: manifest.artifactName,
    artifactSha256: manifest.artifactSha256.toLowerCase(),
    artifactSizeBytes: manifest.artifactSizeBytes,
    releaseUrl: manifest.releaseUrl,
    notes: manifest.notes,
  });
}

/**
 * Cryptographically verifies release metadata (Ed25519) + enforces rollback & SHA-256 checks.
 * Note: Signed metadata verifies release authenticity/integrity; OS Gatekeeper/SmartScreen warnings
 * still depend on platform code-signing certificates.
 */
export function verifySignedReleaseManifest(input: {
  manifest: SignedReleaseManifest;
  publicKeyPem: string;
  currentVersionCode: number;
  expectedPlatform: SignedReleaseManifest['platform'];
  actualArtifactSha256?: string;
}): ManifestVerifyResult {
  const { manifest, publicKeyPem, currentVersionCode, expectedPlatform, actualArtifactSha256 } = input;
  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, reason: 'Malformed release manifest.' };
  }
  if (manifest.platform !== expectedPlatform) {
    return {
      valid: false,
      reason: `Manifest platform "${manifest.platform}" does not match "${expectedPlatform}".`,
      version: manifest.version,
      versionCode: manifest.versionCode,
    };
  }
  if (!Number.isInteger(manifest.versionCode) || manifest.versionCode < currentVersionCode) {
    return {
      valid: false,
      reason: `Rollback rejected: manifest versionCode ${manifest.versionCode} < installed ${currentVersionCode}.`,
      version: manifest.version,
      versionCode: manifest.versionCode,
      isDowngrade: true,
    };
  }
  if (
    !Number.isInteger(manifest.minAllowedVersionCode) ||
    manifest.versionCode < manifest.minAllowedVersionCode
  ) {
    return {
      valid: false,
      reason: 'Manifest violates its own minimum allowed version constraint.',
      version: manifest.version,
      versionCode: manifest.versionCode,
      isDowngrade: true,
    };
  }
  if (!/^[a-f0-9]{64}$/i.test(manifest.artifactSha256)) {
    return {
      valid: false,
      reason: 'Invalid SHA-256 checksum format in release manifest.',
      version: manifest.version,
      versionCode: manifest.versionCode,
      checksumFormatValid: false,
    };
  }
  try {
    const url = new URL(manifest.releaseUrl);
    if (url.protocol !== 'https:') {
      return { valid: false, reason: 'Release artifact URL must use HTTPS.' };
    }
  } catch {
    return { valid: false, reason: 'Malformed release URL in manifest.' };
  }

  let signatureVerified = false;
  try {
    const payload = Buffer.from(canonicalReleaseManifestPayload(manifest), 'utf8');
    const sig = Buffer.from(manifest.signatureBase64, 'base64');
    signatureVerified = crypto.verify(null, payload, publicKeyPem, sig);
  } catch {
    signatureVerified = false;
  }

  if (!signatureVerified) {
    return {
      valid: false,
      reason: 'Ed25519 manifest signature verification failed (possible tampering or untrusted key).',
      version: manifest.version,
      versionCode: manifest.versionCode,
      signatureVerified: false,
      checksumFormatValid: true,
    };
  }

  if (
    actualArtifactSha256 &&
    actualArtifactSha256.trim().toLowerCase() !== manifest.artifactSha256.toLowerCase()
  ) {
    return {
      valid: false,
      reason: 'Downloaded artifact SHA-256 does not match cryptographically signed manifest checksum.',
      version: manifest.version,
      versionCode: manifest.versionCode,
      signatureVerified: true,
      checksumFormatValid: false,
    };
  }

  return {
    valid: true,
    reason: `Verified signed manifest v${manifest.version} (${manifest.platform}).`,
    version: manifest.version,
    versionCode: manifest.versionCode,
    isDowngrade: false,
    signatureVerified: true,
    checksumFormatValid: true,
  };
}
