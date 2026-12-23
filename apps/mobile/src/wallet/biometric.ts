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
 * Second-factor gate, layered ON TOP of the wallet الرمز السري (never a substitute:
 * the الرمز السري is what decrypts the blob, so a biometric bypass alone yields
 * nothing, and the الرمز السري alone is throttled + wiped after repeated failures).
 * - Returns true when biometrics succeed, or when no biometric hardware /
 *   enrollment exists (الرمز السري remains the sole gate — documented limitation).
 * - Device-passcode fallback is DISABLED: knowing the phone's unlock code
 *   (often shared with family) must not satisfy this gate; cancelling falls
 *   back to entering the wallet الرمز السري, which is the cryptographic check.
 */
export async function biometricGate(prompt: string): Promise<boolean> {
  if (!(await biometricAvailable())) return true;
  const res = await LocalAuthentication.authenticateAsync({
    promptMessage: prompt,
    cancelLabel: 'الرمز السري',
    disableDeviceFallback: true,
    fallbackLabel: '',
  });
  return res.success;
}
