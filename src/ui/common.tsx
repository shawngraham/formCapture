import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

/** E-ink friendly: pure black on white, no colour meaning, thick borders, large touch targets. */
export const C = { ink: '#000000', paper: '#ffffff', grey: '#555555', rule: '#999999' };

interface BtnProps {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Btn({ label, onPress, primary, disabled, style }: BtnProps): React.JSX.Element {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      style={[s.btn, primary && s.btnPrimary, disabled && s.btnDisabled, style]}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}>
      <Text style={[s.btnText, primary && s.btnTextPrimary, disabled && s.btnTextDisabled]}>{label}</Text>
    </Pressable>
  );
}

export function Title({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <Text style={s.title}>{children}</Text>;
}

export function Body({ children, bold }: { children: React.ReactNode; bold?: boolean }): React.JSX.Element {
  return <Text style={[s.body, bold && s.bold]}>{children}</Text>;
}

export function Small({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <Text style={s.small}>{children}</Text>;
}

export function Row({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }): React.JSX.Element {
  return <View style={[s.row, style]}>{children}</View>;
}

export function Screen({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <View style={s.screen}>{children}</View>;
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper, padding: 16 },
  title: { fontSize: 26, fontWeight: '700', color: C.ink, marginBottom: 8 },
  body: { fontSize: 19, color: C.ink, marginVertical: 4 },
  bold: { fontWeight: '700' },
  small: { fontSize: 16, color: C.grey, marginVertical: 2 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  btn: {
    minHeight: 52,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderWidth: 3,
    borderColor: C.ink,
    backgroundColor: C.paper,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
    marginVertical: 5,
  },
  btnPrimary: { backgroundColor: C.ink },
  btnDisabled: { borderColor: C.rule },
  btnText: { fontSize: 19, fontWeight: '700', color: C.ink },
  btnTextPrimary: { color: C.paper },
  btnTextDisabled: { color: C.rule },
  input: {
    borderWidth: 2,
    borderColor: C.ink,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 20,
    color: C.ink,
    backgroundColor: C.paper,
    marginVertical: 4,
  },
  rule: { height: 2, backgroundColor: C.ink, marginVertical: 10 },
});
