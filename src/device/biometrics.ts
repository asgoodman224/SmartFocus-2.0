import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

export interface BiometricSupport {
  /** True when the phone has Face ID / Touch ID and the user has set it up. */
  available: boolean;
  /** What to call it in the UI, e.g. "Face ID". */
  label: string;
}

export async function getBiometricSupport(): Promise<BiometricSupport> {
  if (Platform.OS === 'web') return { available: false, label: 'Face ID' };
  const [hasHardware, isEnrolled, types] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
    LocalAuthentication.supportedAuthenticationTypesAsync(),
  ]);
  const { AuthenticationType } = LocalAuthentication;
  let label = 'Biometric unlock';
  if (types.includes(AuthenticationType.FACIAL_RECOGNITION)) label = Platform.OS === 'ios' ? 'Face ID' : 'Face unlock';
  else if (types.includes(AuthenticationType.FINGERPRINT)) label = Platform.OS === 'ios' ? 'Touch ID' : 'Fingerprint';
  return { available: hasHardware && isEnrolled, label };
}

/** Shows the system Face ID / Touch ID prompt, falling back to the passcode. */
export async function authenticate(promptMessage: string): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: 'Cancel',
    disableDeviceFallback: false,
  });
  return result.success;
}
