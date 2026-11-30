/**
 * A random id like "ios-mbc1x2y3-k4j5h6g7f8", for check-ins and this app
 * install. It only needs to be unique for one participant, not secret.
 */
export function randomId(prefix = 'ios'): string {
  const random = Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}
