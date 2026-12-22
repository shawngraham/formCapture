import React, { useState } from 'react';
import { View } from 'react-native';
import { describePermission } from '../sdk/permissions';
import { Body, Btn, Row, Screen, Small, Title } from './common';

interface Props {
  missing: string[];
  /** What the host returned on the last check/request. Kept by the parent so it survives re-routing. */
  log: string[];
  /** Runs the request round (owned by the parent). */
  onRequest: () => Promise<void>;
  /** Skip the check and try the real work; a file error will then say what is actually wrong. */
  onTryAnyway: () => void;
  onClose: () => void;
}

/**
 * Shown before the system permission dialog. The system dialog's default choice is
 * "Allow this time only", which expires when the plugin closes; only "Always allow" persists.
 * The permission request's description text is not displayed in the first-time dialog, so this
 * screen is where the user is told which choice to make.
 */
export default function PermissionGate({ missing, log, onRequest, onTryAnyway, onClose }: Props): React.JSX.Element {
  const [busy, setBusy] = useState(false);

  const ask = async (): Promise<void> => {
    setBusy(true);
    try {
      await onRequest();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Title>FormCapture needs file access</Title>
      <Body>It needs permission to:</Body>
      {missing.map(p => (
        <Body key={p} bold>
          •  {describePermission(p)}
        </Body>
      ))}
      <View style={{ height: 12 }} />
      <Body>
        In the next dialog, choose <Body bold>Always allow</Body>. "Allow this time only" is cancelled when the
        plugin closes, and you would be asked again every time.
      </Body>
      <Row style={{ marginTop: 16 }}>
        <Btn label={busy ? 'Waiting…' : 'Continue'} primary disabled={busy} onPress={ask} />
        <Btn label="Try anyway" disabled={busy} onPress={onTryAnyway} />
        <Btn label="Close" onPress={onClose} />
      </Row>
      {log.length > 0 && (
        <View style={{ marginTop: 12 }}>
          <Small>What the device reported:</Small>
          {log.map((l, i) => (
            <Small key={`${i}-${l}`}>{l}</Small>
          ))}
        </View>
      )}
    </Screen>
  );
}
