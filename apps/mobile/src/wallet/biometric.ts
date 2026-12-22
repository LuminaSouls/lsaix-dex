import * as LocalAuthentication from 'expo-local-authentication';
export async function biometricAvailable(): Promise<boolean> {
  try {
    const [hw, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return hw && enrolled;
  } catch { return false; }
}
/**
 * Second-factor gate, layered ON TOP of the wallet PIN (never a substitute:
 * the PIN is what decrypts the blob, so a biometric bypass alone yields
 * nothing, and the PIN alone is throttled + wiped after repeated failures).
 * - Returns true when biometrics succeed, or when no biometric hardware /
 *   enrollment exists (PIN remains the sole gate — documented limitation).
 * - Device-passcode fallback is DISABLED: knowing the phone's unlock code
 *   (often shared with family) must not satisfy this gate; cancelling falls
 *   back to entering the wallet PIN, which is the cryptographic check.
 */
export async function biometricGate(prompt: string): Promise<boolean> {
  if (!(await biometricAvailable())) return true;
  const res = await LocalAuthentication.authenticateAsync({
    promptMessage: prompt,
    cancelLabel: 'PIN',
    disableDeviceFallback: true,
    fallbackLabel: '',
  });
  return res.success;
}
