export type DetectionMessage =
  | { type: 'mewnich:get-detection' }
  | { type: 'mewnich:rescan' }
  | { type: 'mewnich:highlight'; enabled: boolean };

export function isDetectionMessage(value: unknown): value is DetectionMessage {
  if (typeof value !== 'object' || value === null || !('type' in value))
    return false;
  return (
    value.type === 'mewnich:get-detection' ||
    value.type === 'mewnich:rescan' ||
    (value.type === 'mewnich:highlight' &&
      'enabled' in value &&
      typeof value.enabled === 'boolean')
  );
}
