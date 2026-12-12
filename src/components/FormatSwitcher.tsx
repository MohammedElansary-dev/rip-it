import { ExportFormat } from '@/utils/subtitles';
import { Pressable, StyleSheet, Text, View } from 'react-native';

const C = {
  surface: '#111111',
  outline: '#2A2A2A',
  secondary: '#C6C6C7',
  accentLime: '#CDFF00',
  accentLimeOnBg: '#0A0A0A',
};

const FORMAT_OPTIONS: { key: ExportFormat; label: string }[] = [
  { key: 'plain', label: 'PLAIN' },
  { key: 'srt', label: 'SRT' },
  { key: 'timed', label: 'TIMED' },
];

interface FormatSwitcherProps {
  value: ExportFormat;
  onChange: (next: ExportFormat) => void;
}

/**
 * Sharp Acid-Lime segmented toggle for switching between Plain, SRT, and Timestamped outputs.
 */
export function FormatSwitcher({ value, onChange }: FormatSwitcherProps) {
  return (
    <View style={styles.bar}>
      {FORMAT_OPTIONS.map((opt, idx) => {
        const active = value === opt.key;
        return (
          <Pressable
            key={opt.key}
            onPress={() => onChange(opt.key)}
            style={[
              styles.cell,
              idx > 0 && styles.cellBorder,
              active && styles.cellActive,
            ]}
          >
            <Text style={[styles.label, active && styles.labelActive]}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.outline,
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  cellBorder: {
    borderLeftWidth: 1,
    borderLeftColor: C.outline,
  },
  cellActive: {
    backgroundColor: C.accentLime,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    color: C.secondary,
  },
  labelActive: {
    color: C.accentLimeOnBg,
  },
});
