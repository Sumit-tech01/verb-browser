import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  validateWebUrl,
  normalizeExplicitUrlCandidate,
  isTrustedChromeSender,
  classifyWebsitePermission,
  evaluateSecureStorageBackend,
  sanitizeHistoryUrl,
  sanitizeUntrustedFilename,
  isBasicTrackerDomain,
} from './index.js';
import {
  canonicalReleaseManifestPayload,
  verifySignedReleaseManifest,
} from './manifest.js';

describe('@verb/security', () => {
  it('blocks dangerous protocols and accepts http/https/verb://newtab', () => {
    expect(validateWebUrl('https://github.com/').ok).toBe(true);
    expect(validateWebUrl('http://127.0.0.1:8080').ok).toBe(true);
    expect(validateWebUrl('verb://newtab').isInternalNewTab).toBe(true);

    expect(validateWebUrl('file:///etc/passwd').ok).toBe(false);
    expect(validateWebUrl('javascript:alert(1)').ok).toBe(false);
    expect(validateWebUrl('data:text/html,<script>alert(1)</script>').ok).toBe(false);
    expect(validateWebUrl('vbscript:msgbox').ok).toBe(false);
    expect(validateWebUrl('customscheme://payload').ok).toBe(false);
  });

  it('normalizes domain and localhost candidates safely', () => {
    expect(normalizeExplicitUrlCandidate('github.com')?.url).toBe('https://github.com/');
    expect(normalizeExplicitUrlCandidate('localhost:3000')?.url).toBe('http://localhost:3000/');
    expect(normalizeExplicitUrlCandidate('javascript tutorials')).toBeNull();
  });

  it('rejects untrusted IPC senders and subframes', () => {
    expect(
      isTrustedChromeSender(
        { senderId: 1, senderFrameUrl: 'file:///app/index.html', isMainFrame: true },
        1
      )
    ).toBe(true);
    expect(
      isTrustedChromeSender(
        { senderId: 2, senderFrameUrl: 'https://evil.example/', isMainFrame: true },
        1
      )
    ).toBe(false);
    expect(
      isTrustedChromeSender(
        { senderId: 1, senderFrameUrl: 'file:///app/index.html', isMainFrame: false },
        1
      )
    ).toBe(false);
  });

  it('refuses silent Linux basic_text safeStorage fallback', () => {
    const linuxFallback = evaluateSecureStorageBackend({
      isEncryptionAvailable: true,
      backend: 'basic_text',
      platform: 'linux',
    });
    expect(linuxFallback.safeToPersistSecrets).toBe(false);
    expect(linuxFallback.warning).toContain('basic_text');

    const macKeychain = evaluateSecureStorageBackend({
      isEncryptionAvailable: true,
      backend: 'keychain',
      platform: 'darwin',
    });
    expect(macKeychain.safeToPersistSecrets).toBe(true);
    expect(macKeychain.warning).toBeNull();
  });

  it('denies dangerous device permissions and prompts for media/geolocation', () => {
    expect(classifyWebsitePermission('media')).toBe('prompt');
    expect(classifyWebsitePermission('geolocation')).toBe('prompt');
    expect(classifyWebsitePermission('usb')).toBe('deny');
    expect(classifyWebsitePermission('openExternal')).toBe('deny');
  });

  it('strips sensitive tokens and enforces domain exclusions in history URLs', () => {
    const clean = sanitizeHistoryUrl(
      'https://app.example.com/callback?code=secret123&page=2#access_token=abc',
      []
    );
    expect(clean.eligible).toBe(true);
    expect(clean.sanitizedUrl).toBe('https://app.example.com/callback?code=%5BREDACTED%5D&page=2');

    const excluded = sanitizeHistoryUrl('https://mail.bank.com/inbox', ['bank.com']);
    expect(excluded.eligible).toBe(false);
  });

  it('sanitizes untrusted filenames against path traversal and detects basic tracker hosts', () => {
    const cleaned = sanitizeUntrustedFilename('../../../../etc/passwd');
    expect(cleaned).not.toContain('..');
    expect(cleaned).not.toContain('/');
    expect(cleaned).toBe('etc_passwd');
    expect(sanitizeUntrustedFilename('..')).toBe('download.bin');
    expect(isBasicTrackerDomain('https://www.google-analytics.com/collect')).toBe(true);
    expect(isBasicTrackerDomain('https://github.com/')).toBe(false);
  });

  it('verifies Ed25519 signed release manifests and rejects tampered, rollback, or checksum mismatches', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const body = {
      version: '0.6.0',
      versionCode: 600,
      platform: 'darwin-x64' as const,
      publishedAt: '2026-12-17T00:00:00Z',
      minAllowedVersionCode: 500,
      artifactName: 'Verb-0.6.0-x64.dmg',
      artifactSha256: 'a'.repeat(64),
      artifactSizeBytes: 120_000_000,
      releaseUrl: 'https://verb.sumitjagtap.dev/releases/Verb-0.6.0-x64.dmg',
      notes: 'Phase 6 Verb Guard hardening build',
    };
    const sig = crypto
      .sign(null, Buffer.from(canonicalReleaseManifestPayload(body), 'utf8'), privateKey)
      .toString('base64');
    const manifest = { ...body, signatureBase64: sig };

    expect(
      verifySignedReleaseManifest({
        manifest,
        publicKeyPem: pubPem,
        currentVersionCode: 500,
        expectedPlatform: 'darwin-x64',
        actualArtifactSha256: 'a'.repeat(64),
      }).valid
    ).toBe(true);

    // Tampered URL fails signature verification
    expect(
      verifySignedReleaseManifest({
        manifest: { ...manifest, releaseUrl: 'https://evil.example/Verb.dmg' },
        publicKeyPem: pubPem,
        currentVersionCode: 500,
        expectedPlatform: 'darwin-x64',
      }).valid
    ).toBe(false);

    // Downgrade rollback rejected
    expect(
      verifySignedReleaseManifest({
        manifest,
        publicKeyPem: pubPem,
        currentVersionCode: 700,
        expectedPlatform: 'darwin-x64',
      }).isDowngrade
    ).toBe(true);

    // Artifact checksum mismatch rejected
    expect(
      verifySignedReleaseManifest({
        manifest,
        publicKeyPem: pubPem,
        currentVersionCode: 500,
        expectedPlatform: 'darwin-x64',
        actualArtifactSha256: 'b'.repeat(64),
      }).valid
    ).toBe(false);
  });
});
