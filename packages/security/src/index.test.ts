import { describe, it, expect } from 'vitest';
import {
  validateWebUrl,
  normalizeExplicitUrlCandidate,
  isTrustedChromeSender,
  classifyWebsitePermission,
  evaluateSecureStorageBackend,
} from './index.js';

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
});
