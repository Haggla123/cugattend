'use client';

import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';

export function isWebAuthnAvailable(): boolean {
  return typeof window !== 'undefined' && browserSupportsWebAuthn();
}

export function detectSmartphonePlatform(): string {
  if (typeof navigator === 'undefined') return 'Smartphone';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Android/i.test(ua)) return 'Android';
  return 'Browser Authenticator';
}

export async function performPasskeyRegistration(
  optionsJSON: PublicKeyCredentialCreationOptionsJSON,
): Promise<RegistrationResponseJSON> {
  if (!isWebAuthnAvailable()) {
    throw new Error(
      'WebAuthn passkeys are not supported in this browser or context. Open CUG Attend on a compatible Android/iOS smartphone over HTTPS or localhost.',
    );
  }
  return startRegistration({ optionsJSON });
}

export async function performPasskeyAuthentication(
  optionsJSON: PublicKeyCredentialRequestOptionsJSON,
): Promise<AuthenticationResponseJSON> {
  if (!isWebAuthnAvailable()) {
    throw new Error(
      'WebAuthn passkeys are not supported in this browser or context. Open CUG Attend on your registered smartphone.',
    );
  }
  return startAuthentication({ optionsJSON });
}
